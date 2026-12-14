import json
import os
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from fastapi.testclient import TestClient
from geodata_engine import spark
from geodata_engine.api import MAX_BODY, create_app
from geodata_engine.store import PostgisStore
from sample_ingestion import MAP_DATA, bridges, roads

PREFIX = "/api/geodata/v1"
HEADERS = {
    "Authorization": "Bearer disposable-test-token",
    "X-Sherpai-Actor": "reviewer",
}
PROVENANCE = {
    "source": "Test survey",
    "source_url": "https://example.test/survey",
    "license": "CC0-1.0",
}


@pytest.fixture
def client():
    dsn = os.getenv("SHERPAI_GEODATA_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Run scripts/test-postgis.py for disposable PostGIS API checks.")
    return TestClient(
        create_app(PostgisStore(dsn), "disposable-test-token"), headers=HEADERS
    )


def feature(feature_id, x, y, feature_type="crosswalk"):
    return {
        "type": "Feature",
        "id": feature_id,
        "properties": {"feature_type": feature_type},
        "geometry": {"type": "Point", "coordinates": [x, y]},
    }


def request(dataset_id, features, *, map_id=None, **fields):
    return {
        "dataset_id": dataset_id,
        "format": "geojson",
        "purpose": "observation" if map_id is None else "map",
        "content": json.dumps({"type": "FeatureCollection", "features": features}),
        "provenance": PROVENANCE,
        **({"map_id": map_id} if map_id is not None else {}),
        **fields,
    }


def submit(client, payload):
    response = client.post(PREFIX + "/ingestions", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def test_auth_and_size_errors():
    client = TestClient(create_app(PostgisStore(None), "disposable-test-token"))
    response = client.get(PREFIX + "/health")
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert client.get(PREFIX + "/health", headers=HEADERS).status_code == 503
    assert (
        client.post(
            PREFIX + "/ingestions", headers=HEADERS, content="hello"
        ).status_code
        == 415
    )
    assert (
        client.post(
            PREFIX + "/ingestions",
            headers={
                **HEADERS,
                "Content-Type": "application/json",
                "Content-Length": str(MAX_BODY + 1),
            },
            content=b"{}",
        ).status_code
        == 413
    )
    assert (
        client.post(
            PREFIX + "/ingestions",
            headers={**HEADERS, "Content-Type": "application/json"},
            content=b'{"id":"a","id":"b"}',
        ).status_code
        == 422
    )


def test_historical_samples_publish_and_list(client):
    health = client.get(PREFIX + "/health")
    assert health.status_code == 200
    assert health.json()["storage"] == "postgresql-postgis"
    assert health.json()["etl_engine"] == "pyspark"
    assert health.json()["spark_version"].startswith("4.1.")
    road_payload = roads()
    with ThreadPoolExecutor(2) as workers:
        results = list(workers.map(lambda _: submit(client, road_payload), range(2)))
    assert results[0] == results[1]
    road = results[0]
    assert road["status"] == "completed"
    assert road["quality"]["valid_count"] == 154
    assert client.get(PREFIX + f"/ingestions/{road['id']}").json() == road

    bridge = submit(client, bridges())
    assert bridge["status"] == "completed"
    observation = client.get(
        PREFIX + f"/observations/{bridge['observation_id']}"
    ).json()
    assert len(observation["features"]) == 91
    assert observation["captured_at"] is None
    assert observation["quality"]["coverage_basis"] == "feature_extent"
    assert observation["provenance"]["source_version"].startswith("2025 / sha256")
    assert observation["features"][0]["id"].startswith("0000")

    versions = client.get(PREFIX + f"/maps/{road['map_id']}/versions").json()
    assert versions["total"] == 1
    assert versions["items"][0]["version_id"] == road["version_id"]
    listed = client.get(PREFIX + "/datasets", params={"limit": 1}).json()
    assert len(listed["items"]) == 1
    assert listed["total"] >= 2


def test_spark_failure_is_retryable_without_partial_publication(client, monkeypatch):
    payload = request(
        "spark-retry-source",
        [feature("fixture", -83, 42)],
        map_id="spark-retry-map",
    )

    def unreachable(_operation):
        raise spark.SparkUnavailable("The Spark driver is unavailable.")

    with monkeypatch.context() as patch:
        patch.setattr(spark, "run", unreachable)
        assert (
            client.get(PREFIX + "/health").json()["detail"]["code"]
            == "spark_unavailable"
        )
        response = client.post(PREFIX + "/ingestions", json=payload)
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == "spark_unavailable"
        assert client.get(PREFIX + "/maps/spark-retry-map/snapshot").status_code == 404
        assert "spark-retry-source" not in {
            item["dataset_id"]
            for item in client.get(PREFIX + "/datasets").json()["items"]
        }
    completed = submit(client, payload)
    assert completed["status"] == "completed"
    assert client.get(PREFIX + "/maps/spark-retry-map/snapshot").status_code == 200


def test_invalid_batch_is_logged_without_publishing_partial_version(client):
    good = feature("one", 1, 1)
    invalid = feature("two", 180, 91)
    payload = request("invalid-dataset", [good, invalid], map_id="invalid-map")
    failed = submit(client, payload)
    assert failed["status"] == "failed"
    assert failed["version_id"] is None
    assert failed["quality"]["valid_count"] == 1
    assert failed["quality"]["error_count"] == 1
    assert submit(client, payload) == failed
    assert client.get(PREFIX + "/maps/invalid-map/snapshot").status_code == 404
    reports = client.get(PREFIX + "/quality/reports").json()["items"]
    assert any(
        report["ingestion_id"] == failed["id"] and report["status"] == "failed"
        for report in reports
    )


def test_queries_use_exact_intersection_pagination_and_full_precision(client):
    polygon = {
        "type": "Feature",
        "id": "donut",
        "properties": {"feature_type": "building"},
        "geometry": {
            "type": "Polygon",
            "coordinates": [
                [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]],
                [[1, 1], [1, 3], [3, 3], [3, 1], [1, 1]],
            ],
        },
    }
    precise = feature("point", 0.000000001234567892345, 0.000000000000123456789)
    payload = request("spatial-dataset", [polygon, precise], map_id="spatial-map")
    initial = submit(client, payload)
    page = client.get(
        PREFIX + "/features",
        params={"map_id": "spatial-map", "bbox": "1.5,1.5,2.5,2.5"},
    )
    assert page.json()["total"] == 0
    page = client.get(
        PREFIX + "/features",
        params={"map_id": "spatial-map", "bbox": "0,0,2,2", "limit": 1},
    )
    assert page.json()["items"][0]["id"] == "donut"
    assert page.json()["total"] == 2
    page = client.get(
        PREFIX + "/features", params={"map_id": "spatial-map", "limit": 1, "offset": 1}
    )
    assert page.json()["items"][0]["geometry"] == precise["geometry"]
    assert (
        client.get(
            PREFIX + "/features", params={"map_id": "spatial-map", "bbox": "2,3,1,4"}
        ).status_code
        == 422
    )
    conflict = {**payload, "content": request("unused", [precise])["content"]}
    assert client.post(PREFIX + "/ingestions", json=conflict).status_code == 409
    successor = submit(
        client, {**conflict, "expected_version_id": initial["version_id"]}
    )
    assert successor["version_id"] != initial["version_id"]


def test_proposal_review_is_atomic_and_versions_can_be_restored(client):
    initial = submit(
        client,
        request(
            "review-base",
            [feature("old", 0, 0)],
            map_id="review-map",
            coverage=[-2, -2, 2, 2],
        ),
    )
    observation = submit(
        client,
        request(
            "review-observation",
            [feature("updated", 1, 0), feature("new", 1, 1)],
            coverage=[-1, -1, 2, 2],
            quality={
                "registration_error_m": 0.65,
                "complete_feature_types": ["crosswalk"],
            },
        ),
    )
    base_version = initial["version_id"]
    selection = {
        "map_id": "review-map",
        "map_version_id": base_version,
        "observation_id": observation["observation_id"],
        "feature_type": "crosswalk",
        "confidence": 0.8,
        "model_version": "test-model",
    }
    modify = {
        **selection,
        "proposal_id": "review-modify",
        "feature_id": "old",
        "change_type": "modified",
        "geometry": {"type": "Point", "coordinates": [1, 0]},
    }
    add = {
        **selection,
        "proposal_id": "review-add",
        "feature_id": "new",
        "change_type": "added",
        "geometry": {"type": "Point", "coordinates": [1, 1]},
    }
    unreachable = client.post(
        PREFIX + "/proposals",
        json={"proposals": [modify, {**add, "proposal_id": "missing/review"}]},
    )
    assert unreachable.status_code == 422
    assert (
        client.get(PREFIX + "/proposals", params={"map_id": "review-map"}).json()[
            "total"
        ]
        == 0
    )
    stage = client.post(PREFIX + "/proposals", json={"proposals": [modify, add]})
    assert stage.status_code == 200, stage.text
    assert stage.json()["items"][0]["review_status"] == "pending_review"
    filters = {
        "map_id": "review-map",
        "map_version_id": base_version,
        "observation_id": observation["observation_id"],
        "review_status": "pending_review",
    }
    assert client.get(PREFIX + "/proposals", params=filters).json()["total"] == 2
    assert (
        client.get(
            PREFIX + "/proposals",
            params={**filters, "observation_id": "other"},
        ).json()["total"]
        == 0
    )
    snapshot_url = PREFIX + "/maps/review-map/snapshot"
    assert client.get(snapshot_url).json()["version_id"] == base_version

    def accept(_attempt):
        return client.post(
            PREFIX + "/proposals/review-modify/review", json={"decision": "accepted"}
        )

    with ThreadPoolExecutor(2) as workers:
        reviews = list(workers.map(accept, range(2)))
    assert [review.status_code for review in reviews] == [200, 200]
    published = reviews[0].json()["version_id"]
    assert reviews[1].json() == reviews[0].json()
    snapshot = client.get(snapshot_url).json()
    assert snapshot["coverage"] == [-2, -2, 2, 2]
    assert snapshot["features"][0]["geometry"] == modify["geometry"]
    old = client.get(snapshot_url, params={"version_id": base_version}).json()
    assert old["features"][0]["geometry"]["coordinates"] == [0, 0]
    assert (
        client.post(
            PREFIX + "/proposals/review-add/review",
            json={"decision": "accepted"},
        ).status_code
        == 409
    )
    rejected = client.post(
        PREFIX + "/proposals/review-add/review", json={"decision": "rejected"}
    ).json()
    assert rejected["version_id"] is None
    assert rejected["proposal"]["review_status"] == "rejected"

    comparison = client.get(
        PREFIX + "/maps/review-map/compare",
        params={"before_version_id": base_version, "after_version_id": published},
    ).json()
    assert comparison["items"] == [{"feature_id": "old", "change_type": "modified"}]
    previous = client.get(
        PREFIX + "/maps/review-map/history",
        params={"feature_id": "old"},
    ).json()
    assert previous["total"] == 2
    rollback_request = {"version_id": base_version, "expected_version_id": published}
    rollback = client.post(
        PREFIX + "/maps/review-map/rollback", json=rollback_request
    ).json()
    assert rollback["restored_from_version_id"] == base_version
    assert (
        client.post(PREFIX + "/maps/review-map/rollback", json=rollback_request).json()
        == rollback
    )
    assert client.get(snapshot_url).json()["features"] == old["features"]


def test_runtime_role_cannot_rewrite_versions_or_features(client):
    with psycopg.connect(os.environ["SHERPAI_GEODATA_TEST_DATABASE_URL"]) as conn:
        for relation in ("geodata.map_versions", "geodata.features"):
            assert conn.execute(
                "SELECT has_table_privilege(%s, 'INSERT')", (relation,)
            ).fetchone()[0]
            assert not conn.execute(
                "SELECT has_table_privilege(%s, 'UPDATE')", (relation,)
            ).fetchone()[0]
            assert not conn.execute(
                "SELECT has_table_privilege(%s, 'DELETE')", (relation,)
            ).fetchone()[0]


def review(client, payload):
    response = client.post(PREFIX + "/validations", json=payload)
    assert response.status_code == 200, response.text
    value = response.json()
    return (
        value,
        PREFIX + "/validations/" + value["id"] + "/confirm",
        {"fingerprint": value["fingerprint"]},
    )


def test_review_recovery(client, monkeypatch):
    payload = request(
        "draft", [feature("001", 1, 2)], map_id="draft", attribution="team"
    )
    result, url, body = review(client, payload)
    base = PREFIX + "/maps/draft"
    assert client.get(base + "/snapshot").status_code == 404
    assert result["preview"][0]["id"] == "001"
    assert (
        client.post(
            url, json=body, headers={"Authorization": "Bearer invalid"}
        ).status_code
        == 401
    )
    assert (
        client.post(url, json=body, headers={"X-Sherpai-Actor": "other"}).status_code
        == 404
    )
    assert client.post(url, json={"fingerprint": "other"}).status_code == 409

    def fail(*args, **kwargs):
        raise psycopg.OperationalError("private detail")

    with monkeypatch.context() as patch:
        patch.setattr(PostgisStore, "_publish", fail)
        failure = client.post(url, json=body)
        assert failure.status_code == 503 and "private detail" not in failure.text
    assert client.get(base + "/snapshot").status_code == 404
    with ThreadPoolExecutor(2) as pool:
        first, second = pool.map(lambda _: client.post(url, json=body).json(), range(2))
    assert first == second and first["version_id"]
    metrics = first["quality"]["metrics"]
    assert metrics["validation_id"] == result["id"]
    assert metrics["profile"] == result["quality"]["metrics"]["profile"]
    assert metrics["load_ms"] >= 0
    restarted = TestClient(
        create_app(
            PostgisStore(os.environ["SHERPAI_GEODATA_TEST_DATABASE_URL"]),
            "disposable-test-token",
        ),
        headers=HEADERS,
    )
    assert restarted.post(url, json=body).json() == first
    assert client.get(base + "/versions").json()["total"] == 1
    assert (
        client.get(PREFIX + "/features?map_id=draft&feature_id=missing").json()["total"]
        == 0
    )
    assert client.get(PREFIX + "/validations").json()["total"] >= 1
    _, url, body = review(
        client, dict(payload, expected_version_id=first["version_id"])
    )
    submit(
        client,
        dict(payload, expected_version_id=first["version_id"], description="different"),
    )
    assert client.post(url, json=body).status_code == 409


def test_bulk_load_round_trip(client):
    features = [feature(f"{i:05}", -83, 42) for i in range(2000)]
    features[-1]["properties"]["description"] = "A\tB\nCafé \\N"
    payload = request("bulk", features, map_id="bulk-map")
    report, url, body = review(client, payload)
    assert len(report["preview"]) == 25
    assert report["quality"]["metrics"]["profile"]["feature_types"] == {
        "crosswalk": 2000
    }
    assert client.post(url, json=body).json()["status"] == "completed"
    snapshot = client.get(PREFIX + "/maps/bulk-map/snapshot").json()["features"]
    assert len(snapshot) == 2000
    assert (
        snapshot[-1]["properties"]["description"]
        == features[-1]["properties"]["description"]
    )


def test_observation_review(client):
    payload = request("survey", [feature("missing", 999, 1)])
    report, url, body = review(client, payload)
    assert (
        report["status"] == "failed" and client.post(url, json=body).status_code == 409
    )
    assert client.post(url.replace("/confirm", "/export"), json=body).status_code == 409
    before = client.get(PREFIX + "/observations").json()["total"]
    report, url, body = review(
        client,
        dict(
            payload,
            format="csv",
            content="id,feature_type,longitude,latitude\n001,bridge,1,2",
        ),
    )
    assert client.get(PREFIX + "/observations").json()["total"] == before
    saved = client.post(url, json=body).json()
    assert saved["observation_id"] and client.post(url, json=body).json() == saved
    assert client.get(PREFIX + "/observations").json()["total"] == before + 1


def test_change_counts_and_direction(client):
    def snapshot(ring, line, extra, parent=None):
        features = [
            feature("polygon", 1, 1),
            feature("line", 1, 1),
            feature(extra, 1, 1),
        ]
        features[0]["geometry"] = dict(type="Polygon", coordinates=[ring])
        features[1]["geometry"] = dict(type="LineString", coordinates=line)
        return submit(
            client,
            request("changes", features, map_id="changes", expected_version_id=parent),
        )["version_id"]

    a, b, c = [0, 0], [1, 1], [1, 0]
    v1 = snapshot([a, b, c, a], [a, b], "removed")
    v2 = snapshot([b, a, c, b], [b, a], "added", v1)
    base = PREFIX + "/maps/changes"
    versions = dict(before_version_id=v1, after_version_id=v2)
    result = client.get(base + "/compare", params=versions).json()
    counts = dict(added=1, removed=1, modified=1, unchanged=1)
    assert result["counts"] == counts
    assert result["items"] == [
        dict(feature_id="added", change_type="added"),
        dict(feature_id="line", change_type="modified"),
        dict(feature_id="removed", change_type="removed"),
    ]
    paged = client.get(
        base + "/compare",
        params=dict(versions, limit=1, offset=2, include_geometry="true"),
    ).json()
    assert paged["counts"] == counts and paged["total"] == 3
    assert paged["items"] == [
        dict(
            feature_id="removed",
            change_type="removed",
            geometry=dict(type="Point", coordinates=[1, 1]),
        ),
    ]
    empty = client.get(base + "/compare", params=dict(versions, offset=3)).json()
    assert empty["counts"] == counts and empty["total"] == 3 and empty["items"] == []
    assert (
        client.post(
            base + "/rollback", json=dict(version_id=v2, expected_version_id=v1)
        ).status_code
        == 409
    )


def test_bridge_cleanup_export_is_complete_private_and_does_not_publish(client):
    before = client.get(PREFIX + "/observations").json()["total"]
    result, url, body = review(client, bridges())
    assert result["status"] == "ready"
    assert len(result["preview"]) == 25
    report = result["quality"]
    assert report["input_count"] == 96
    assert report["valid_count"] == 91
    assert report["duplicate_count"] == report["repaired_count"] == 5
    assert report["error_count"] == report["rejected_count"] == 0
    assert report["metrics"]["categories"] == {
        "valid": 86,
        "csv_normalized": 5,
        "duplicate_feature": 5,
    }
    export = url.replace("/confirm", "/export")
    assert (
        client.post(export, json=body, headers={"X-Sherpai-Actor": "other"}).status_code
        == 404
    )
    assert client.post(export, json={"fingerprint": "other"}).status_code == 409
    rows = client.post(export, json=body).json()["features"]
    assert len(rows) == len({row["id"] for row in rows}) == 91
    assert rows[:25] == result["preview"]
    assert client.get(PREFIX + "/observations").json()["total"] == before
    saved = client.post(url, json=body).json()
    assert saved["quality"]["repaired_count"] == 5
    stored = client.get(PREFIX + "/observations/" + saved["observation_id"]).json()[
        "features"
    ]
    assert sorted(rows, key=lambda row: row["id"]) == sorted(
        stored, key=lambda row: row["id"]
    )


def test_bundled_sources_match_published_records(client):
    from shapely import total_bounds
    from shapely.geometry import shape

    for payload in (roads(), bridges()):
        saved = submit(client, payload)
        if payload["format"] == "geojson":
            data = client.get(
                PREFIX + f"/maps/{saved['map_id']}/snapshot",
                params={"version_id": saved["version_id"]},
            ).json()
            expected = {
                item["id"]: (item["geometry"], item["properties"])
                for item in json.loads(payload["content"])["features"]
            }
        else:
            data = client.get(
                PREFIX + f"/observations/{saved['observation_id']}"
            ).json()
            inventory = json.loads(
                (MAP_DATA / "ann-arbor-bridges-2025.json").read_text()
            )
            expected = {
                r["id"]: (
                    {"type": "Point", "coordinates": r["at"]},
                    {
                        "feature_type": r["kind"],
                        "facility": r["facility"],
                        "crosses": r["crosses"],
                        "length_m": str(r["lengthM"]).removesuffix(".0"),
                    },
                )
                for r in inventory["records"]
            }
        assert data["coverage"] == pytest.approx(
            total_bounds([shape(g) for g, _ in expected.values()])
        )
        assert data["provenance"] == payload["provenance"]
        assert len(data["features"]) == len(expected)
        for actual in data["features"]:
            geometry, attributes = expected[actual["id"]]
            assert actual["geometry"] == geometry
            assert (
                dict(actual["properties"], feature_type=actual["feature_type"])
                == attributes
            )


def test_mapdiff_pending_batch_against_postgis(client, monkeypatch):
    """Use MapDiff's synthetic vectors and deterministic scores without research data."""
    from contextlib import nullcontext
    from pathlib import Path
    from types import SimpleNamespace

    pytest.importorskip("torch")
    product = Path(__file__).resolve().parents[3] / "mapdiff-ai"
    monkeypatch.syspath_prepend(str(product))
    monkeypatch.syspath_prepend(str(product / "tests"))
    from test_mapdiff import packages, vector_classifier, prediction
    from mapdiff_ai import api

    original, observed = packages()

    def publish(package, **kwargs):
        items = [
            {
                "type": "Feature",
                "id": f.id,
                "geometry": f.geometry.model_dump(),
                "properties": dict(f.properties, feature_type=f.feature_type),
            }
            for f in package.features
        ]
        _, url, body = review(
            client, request("paired", items, coverage=package.coverage, **kwargs)
        )
        return client.post(url, json=body).json()

    base = publish(original, map_id="paired")["version_id"]
    survey = publish(observed, quality=observed.quality)["observation_id"]
    monkeypatch.setattr(api, "geodata_client", lambda: nullcontext(client))
    monkeypatch.setattr(
        api,
        "require_artifact",
        lambda: SimpleNamespace(network=None, version="test-model"),
    )
    monkeypatch.setattr(prediction, "probabilities", vector_classifier)
    result = api.execute_prediction(
        api.PredictionRequest(map_id="paired", version_id=base, observation_id=survey)
    )
    assert {p.change_type for p in result["proposals"]} == {
        "added",
        "modified",
        "removed",
    }
    assert all(
        p.map_version_id == base and p.review_status == "pending_review" and p.evidence
        for p in result["proposals"]
    )
    assert client.get(PREFIX + "/maps/paired/versions").json()["total"] == 1
