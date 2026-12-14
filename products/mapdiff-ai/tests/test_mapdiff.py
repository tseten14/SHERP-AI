import importlib
import json
import os
from pathlib import Path
import sqlite3
from time import monotonic, sleep

from fastapi.testclient import TestClient
import httpx
import numpy as np
import pytest
from shapely.geometry import LineString, Polygon, mapping
import torch

from sherpai_mapping_contracts import MapSnapshot, ObservationPackage

from mapdiff_ai import api
from mapdiff_ai.dataset import oracle_examples
from mapdiff_ai.geometry import Candidate, Feature, associate, local_transformers, project_geometry
from mapdiff_ai.model import CLASSES, MODEL_ARCHITECTURE, GeometryChangeNet, choose_device, load_checkpoint
from mapdiff_ai.oracle_ingestion import DEFAULT_LOGS, export_requests
from mapdiff_ai.train import store

prediction = importlib.import_module("mapdiff_ai.predict")
COVERAGE = (-77.002, 38.898, -76.998, 38.902)
PROVENANCE = {"source": "unit-test vectors"}
TOKEN = "unit-test-token"
HEADERS = {"Authorization": f"Bearer {TOKEN}"}


def crosswalk(identifier, x, y):
    _, inverse = local_transformers(COVERAGE)
    geometry = Polygon([(x, y), (x + 4, y), (x + 4, y + 2), (x, y + 2)])
    return {
        "id": identifier, "feature_type": "crosswalk",
        "geometry": mapping(project_geometry(geometry, inverse)), "properties": {"surveyed": True},
    }


def packages(*, complete=True):
    original = MapSnapshot.model_validate({
        "map_id": "known", "version_id": "v1", "coverage": COVERAGE, "provenance": PROVENANCE,
        "features": [crosswalk("old", -30, 0), crosswalk("existing", 0, 0)],
    })
    observation = ObservationPackage.model_validate({
        "observation_id": "survey", "source": "field", "coverage": COVERAGE, "provenance": PROVENANCE,
        "features": [crosswalk("other-id", 1, 0), crosswalk("new", 30, 0)],
        "quality": {"registration_error_m": 0.1, "complete_feature_types": ["crosswalk"] if complete else []},
    })
    return original, observation


def vector_classifier(_, vectors):
    scores = np.zeros((len(vectors), len(CLASSES)), dtype=float)
    for index, (before, after, *rest) in enumerate(vectors):
        decision = "modified" if before and after else "added" if after else "removed"
        scores[index, CLASSES.index(decision)] = 0.9
    return scores


def test_metric_projection_and_association_agree_with_lon_lat():
    projected, inverse = local_transformers(COVERAGE)
    metric_line = LineString([(0, 0), (10, 0)])
    geographic = project_geometry(metric_line, inverse)
    assert geographic.coords[0] == pytest.approx((-77, 38.9))
    assert project_geometry(geographic, projected).length == pytest.approx(10)
    close = LineString([(0, 0.15), (10, 0.15)])
    distant = LineString([(0, 18), (10, 18)])
    old = Feature("old", "lane_boundary", metric_line)
    near = Feature("new-id", "lane_boundary", close)
    far = Feature("old", "lane_boundary", distant)
    assert associate([old], [far, near]) == [Candidate(old, near), Candidate(None, far)]


def test_prediction_stages_georeferenced_shapes_with_stable_identity(monkeypatch):
    monkeypatch.setattr(prediction, "probabilities", vector_classifier)
    original, observed = packages()
    result = prediction.predict(original, observed, None, "test-model")
    proposals = {item.change_type: item for item in result["proposals"]}
    assert set(proposals) == {"added", "removed", "modified"}
    assert proposals["modified"].feature_id == "existing"
    assert proposals["modified"].evidence["observation_feature_id"] == "other-id"
    assert proposals["modified"].evidence["centroid_shift_m"] == pytest.approx(1)
    assert proposals["removed"].geometry == original.features[0].geometry
    assert proposals["added"].geometry == observed.features[1].geometry
    assert all(item.review_status == "pending_review" for item in proposals.values())
    assert result == prediction.predict(original, observed, None, "test-model")


def test_removal_requires_certified_coverage_and_additions_are_bounded(monkeypatch):
    monkeypatch.setattr(prediction, "probabilities", vector_classifier)
    original, observed = packages(complete=False)
    result = prediction.predict(original, observed, None, "test-model")
    assert {item.change_type for item in result["proposals"]} == {"added", "modified"}

    narrowed = original.model_copy(update={"coverage": (-77.002, 38.898, -76.9999, 38.902)})
    result = prediction.predict(narrowed, observed, None, "test-model")
    assert {item.change_type for item in result["proposals"]} == {"modified"}

    incompatible = observed.model_copy(update={"coverage": (-78, 38.5, -77.8, 38.6)})
    with pytest.raises(ValueError, match="do not overlap"):
        prediction.predict(original, incompatible, None, "test-model")

    invalid = observed.model_copy(update={"quality": {"registration_error_m": True}})
    with pytest.raises(ValueError, match="registration_error_m"):
        prediction.predict(original, invalid, None, "test-model")


def test_checkpoint_loads_weights_and_rejects_incompatible_metadata(tmp_path):
    model = GeometryChangeNet()
    report = {"model_version": "test-weights"}
    store(tmp_path, model, report)
    restored, version = load_checkpoint(tmp_path / "checkpoint.pt")
    assert version == "test-weights"
    inputs = torch.ones((2, 11))
    torch.testing.assert_close(restored(inputs), model(inputs))
    raw = torch.load(tmp_path / "checkpoint.pt", weights_only=True)
    raw["architecture"] = "incompatible"
    torch.save(raw, tmp_path / "wrong.pt")
    with pytest.raises(ValueError, match="architecture"):
        load_checkpoint(tmp_path / "wrong.pt")
    assert choose_device("cpu").type == "cpu"
    if torch.backends.mps.is_available():
        assert GeometryChangeNet().to(choose_device("mps"))(inputs.to("mps")).shape == (2, 4)
    else:
        with pytest.raises(ValueError, match="MPS"):
            choose_device("mps")


@pytest.fixture
def geodata_service(monkeypatch, tmp_path):
    monkeypatch.setenv("SHERPAI_MAPPING_TOKEN", TOKEN)
    monkeypatch.setenv("SHERPAI_MAPDIFF_JOB_DB", str(tmp_path / "jobs.sqlite3"))
    original, observed = packages()
    calls = []

    def upstream(request):
        assert request.headers["Authorization"] == HEADERS["Authorization"]
        calls.append(request)
        if request.url.path.endswith("/snapshot"):
            return httpx.Response(200, json=original.model_dump(mode="json"))
        if request.url.path.endswith("/observations/missing"):
            return httpx.Response(404)
        if request.url.path.endswith("/observations/survey"):
            return httpx.Response(200, json=observed.model_dump(mode="json"))
        if request.url.path.endswith("/proposals") and request.method == "POST":
            return httpx.Response(200, json={"items": json.loads(request.content)["proposals"]})
        if request.url.path.endswith("/proposals"):
            return httpx.Response(200, json={"items": [], "limit": 50, "offset": 0, "total": 0})
        return httpx.Response(404)

    monkeypatch.setattr(api, "geodata_client", lambda: httpx.Client(
        base_url="https://example.test", headers=HEADERS, transport=httpx.MockTransport(upstream),
    ))
    return tmp_path, calls


@pytest.fixture
def artifact_and_client(monkeypatch, geodata_service):
    tmp_path, _ = geodata_service
    monkeypatch.setenv("SHERPAI_MAPDIFF_ARTIFACT_DIR", str(tmp_path))
    report = {"model_version": "test-weights", "trained_at": "2026-12-03T20:00:00+00:00",
              "architecture": MODEL_ARCHITECTURE, "training_source": "test", "splits": {}}
    store(tmp_path, GeometryChangeNet(), report)
    monkeypatch.setattr(prediction, "probabilities", vector_classifier)
    return geodata_service


def test_shipped_checkpoint_stages_real_predictions(geodata_service, monkeypatch):
    _, requests = geodata_service
    monkeypatch.delenv("SHERPAI_MAPDIFF_ARTIFACT_DIR", raising=False)
    with TestClient(api.app, headers=HEADERS) as client:
        version = client.get("/api/mapdiff/v1/models").json()["active_version"]
        assert version == client.get("/api/mapdiff/v1/metrics").json()["model_version"]
        result = client.post("/api/mapdiff/v1/predict", json={
            "map_id": "known", "version_id": "v1", "observation_id": "survey",
        })
        assert result.status_code == 200
        assert result.json()["model_version"] == version
        staged = json.loads(requests[-1].content)["proposals"]
        assert sorted(row["change_type"] for row in staged) == ["added", "modified", "removed"]
        assert all(row["review_status"] == "pending_review" for row in staged)
        original, observed = packages(complete=False)
        actual = prediction.predict(original, observed, api.require_artifact().network, version)
        assert "removed" not in {p.change_type for p in actual["proposals"]}


def test_private_api_reads_authoritative_versions_and_stages_all(artifact_and_client):
    output, requests = artifact_and_client
    with TestClient(api.app) as client:
        assert client.get("/api/mapdiff/v1/models").status_code == 401
        assert client.get("/api/mapdiff/v1/health").status_code == 401
        assert client.get("/api/mapdiff/v1/health", headers=HEADERS).json()["status"] == "ok"
        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404
        assert client.get("/api/mapdiff/v1/models/", headers=HEADERS).status_code == 404
        too_large = client.post("/api/mapdiff/v1/predict", headers=HEADERS, content=b"x" * (16 * 1024 + 1))
        assert too_large.status_code == 413
        oversized_stream = client.post(
            "/api/mapdiff/v1/predict", headers=HEADERS, content=iter([b"x" * 8192, b"y" * 8193]),
        )
        assert oversized_stream.status_code == 413
        assert client.get("/api/mapdiff/v1/models", headers=HEADERS).json()["active_version"] == "test-weights"
        assert client.get("/api/mapdiff/v1/metrics", headers=HEADERS).json()["splits"] == {}
        assert client.post("/api/mapdiff/v1/predict", headers=HEADERS, json={"map_id": "../a",
                           "observation_id": "survey"}).status_code == 422
        result = client.post("/api/mapdiff/v1/predict", headers=HEADERS, json={
            "map_id": "known", "version_id": "v1", "observation_id": "survey",
        })
        assert result.status_code == 200
        assert len(result.json()["proposals"]) == 3
        assert len(requests) == 3
        assert requests[0].url.params["version_id"] == "v1"
        assert all(x["review_status"] == "pending_review" for x in json.loads(requests[2].content)["proposals"])
        (output / "checkpoint.pt").write_text("corrupt")
        assert client.get("/api/mapdiff/v1/models", headers=HEADERS).json()["active_version"] is None
        assert client.get("/api/mapdiff/v1/metrics", headers=HEADERS).status_code == 503


@pytest.mark.parametrize(("proposal_count", "status"), [(100, 200), (101, 422)])
def test_prediction_respects_atomic_geodata_batch_limit(
    artifact_and_client, monkeypatch, proposal_count, status,
):
    original, observed = packages()
    original = original.model_copy(update={"features": []})
    observed = ObservationPackage.model_validate({
        **observed.model_dump(),
        "features": [
            crosswalk(f"added-{index}", (index % 11) * 8, (index // 11) * 8)
            for index in range(proposal_count)
        ],
    })
    submitted = []

    def geodata_request(client, method, path, **kwargs):
        if method == "POST":
            batch = kwargs["json"]["proposals"]
            submitted.append(len(batch))
            return {"items": batch}
        package = original if path.endswith("/snapshot") else observed
        return package.model_dump(mode="json")

    monkeypatch.setattr(api, "geodata_json", geodata_request)
    with TestClient(api.app) as client:
        response = client.post("/api/mapdiff/v1/predict", headers=HEADERS, json={
            "map_id": "known", "version_id": "v1", "observation_id": "survey",
        })
    assert response.status_code == status
    if status == 200:
        assert submitted == [100]
        assert len(response.json()["proposals"]) == 100
    else:
        assert submitted == []
        assert "GeoData accepts up to 100 per batch" in response.json()["detail"]


def test_background_job_persists_completion_and_surfaces_failure(artifact_and_client):
    output, _ = artifact_and_client

    def wait_for_job(client, path):
        started = monotonic()
        while monotonic() - started < 5:
            result = client.get(path, headers=HEADERS).json()
            if result["status"] in {"succeeded", "failed"}:
                return result
            sleep(0.025)
        pytest.fail("Background prediction did not finish")

    with TestClient(api.app) as client:
        response = client.post("/api/mapdiff/v1/jobs", headers=HEADERS, json={
            "map_id": "known", "version_id": "v1", "observation_id": "survey",
        })
        assert response.status_code == 202
        successful_path = f"/api/mapdiff/v1/jobs/{response.json()['job_id']}"
        assert wait_for_job(client, successful_path)["status"] == "succeeded"
        response = client.post("/api/mapdiff/v1/jobs", headers=HEADERS, json={
            "map_id": "known", "version_id": "v1", "observation_id": "missing",
        })
        assert response.status_code == 202
        failed = wait_for_job(client, f"/api/mapdiff/v1/jobs/{response.json()['job_id']}")
        assert failed["error"]["status_code"] == 404
    job_id = successful_path.rsplit("/", 1)[1]
    with sqlite3.connect(output / "jobs.sqlite3") as database:
        database.execute("UPDATE mapdiff_jobs SET status = 'running', lease_until = 0 WHERE job_id = ?", (job_id,))
    with TestClient(api.app) as client:
        assert wait_for_job(client, successful_path)["result"]["version_id"] == "v1"


def test_pinned_oracle_dataset_and_ingestion_requests(tmp_path):
    directory = os.environ.get("SHERPAI_MAPDIFF_TEST_DATA_DIR")
    if directory is None:
        pytest.skip("Set SHERPAI_MAPDIFF_TEST_DATA_DIR to a verified TbV subset")
    root = Path(directory)
    samples, metadata = oracle_examples(root)
    assert len(samples) == 175
    assert metadata["included_events"] == {"added": 6, "removed": 19}
    for scenario, log_id in DEFAULT_LOGS.items():
        location = tmp_path / scenario
        export_requests(root, log_id, location)
        expectation = json.loads((location / "expected.json").read_text())
        assert expectation[scenario]
        request = json.loads((location / "observation-ingestion.json").read_text())
        coordinate = json.loads(request["content"])["features"][0]["geometry"]["coordinates"][0][0]
        assert -78 < coordinate[0] < -76 and 38 < coordinate[1] < 40
