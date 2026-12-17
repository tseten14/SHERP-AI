import json
import time

import pytest
from fastapi.testclient import TestClient
from test_media import clip

from api import app, jobs
from media import frames, inspect
from models import Observation


@pytest.fixture
def client():
    with TestClient(
        app, base_url="http://127.0.0.1:8186", headers={"x-geovideo": "1"}
    ) as c:
        yield c


def test_workspace_theme(client):
    for name in ("companion.css", "chrome.css", "styles.css"):
        response = client.get("/theme/" + name)
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/css")
    assert client.get("/theme/package.json").status_code == 404


def test_untrusted(client):
    url = "/videos?ext=mp4"
    assert (
        client.post(
            url, content=b"x", headers={"origin": "https://example.org"}
        ).status_code
        == 403
    )
    assert (
        client.post(url, content=b"x", headers={"host": "example.org"}).status_code
        == 400
    )
    assert client.post("/videos?ext=../mov", content=b"x").status_code == 415
    assert client.post(url, content=b"garbage").status_code == 422
    assert client.get("/videos/missing").status_code == 404
    assert not jobs


def test_job(client, tmp_path):
    data = clip(tmp_path / "road.mov").read_bytes()
    res = client.post("/videos?ext=mov", content=data)
    assert res.status_code == 200, res.text
    key = res.json()["key"]
    root = jobs[key].folder
    url = "/videos/" + key
    assert client.post(url, json={"provider": "unknown"}).status_code == 422
    assert client.post(url, json={}).json()["status"] == "queued"
    assert client.post(url, json={}).status_code == 409
    assert client.post(url + "/cancel").json()["status"] == "cancelled"
    assert not (root / "annotated.mp4").exists()
    assert client.post(url, json={}).status_code == 200
    for _ in range(300):
        state = client.get(url).json()
        if state["status"] not in ("processing", "queued"):
            break
        time.sleep(0.1)
    assert state["status"] == "complete", state
    assert state["variable_rate"] and state["frames"] == 4
    assert client.get(url + "/index").json() == [0]
    assert client.get(url + "/frames/0").json()[-1]["frame_index"] == 3
    assert client.get(url + "/frames/-1").status_code == 404
    rows = client.get(url + "/files/observations.ndjson").text.splitlines()
    assert "location" not in json.loads(rows[0])["metadata"]
    assert key not in "".join(rows)
    for row in rows[1:]:
        Observation.model_validate_json(row)
    assert client.get(url + "/files/source").status_code == 404
    for name in ("review.mp4", "annotated.mp4"):
        assert (
            client.get(
                url + "/files/" + name, headers={"range": "bytes=0-50"}
            ).status_code
            == 206
        )
        path = tmp_path / name
        path.write_bytes(client.get(url + "/files/" + name).content)
        assert [t for t, _ in frames(path, inspect(path))] == [0, 3000, 9000, 12000]
    assert data == (root / "source").read_bytes()
    assert client.delete(url).status_code == 200
    assert not root.exists()
    assert client.get(url).status_code == 404


def test_paged_timeline_and_version(client, tmp_path):
    data = clip(tmp_path / "long.mp4", range(0, 121 * 3000, 3000)).read_bytes()
    key = client.post("/videos?ext=mp4", content=data).json()["key"]
    url = "/videos/" + key
    client.post(url, json={"objects": False, "faces": False, "vehicles": False})
    for _ in range(300):
        state = client.get(url).json()
        if state["status"] == "complete":
            break
        time.sleep(0.1)
    assert state["status"] == "complete", state
    assert client.get(url + "/index").json() == [0, 4]
    assert len(client.get(url + "/frames/0").json()) == 120
    rows = client.get(url + "/frames/1").json()
    assert len(rows) == 1 and rows[0]["timestamp"] == 4
    with pytest.raises(ValueError):
        Observation.model_validate({**rows[0], "schema_version": "2.0"})


def test_geovision_with_sidecars(client, tmp_path):
    if not client.get("/capabilities").json()["geovision"]["available"]:
        pytest.skip("GeoVision weights not installed")
    data = clip(tmp_path / "drive.mp4", range(0, 15 * 3000, 3000)).read_bytes()
    key = client.post("/videos?ext=mp4", content=data).json()["key"]
    url = "/videos/" + key
    assert client.post(url + "/sidecars/no", content="bad").status_code == 404
    csv = "t,lat,lon,accuracy_m,speed_mps\n-1,41.9999,-83,4,11\n0,42,-83,4,11\n1,42.0001,-83,4,11"
    imu = "t,ax,gz\n" + "\n".join(f"{i / 10},-5,0" for i in range(6))
    roads = {
        "type": "FeatureCollection",
        "features": [
            {
                "id": "A",
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-83, 42], [-83, 42.001]],
                },
            }
        ],
    }
    for slot, body in [("telemetry", csv), ("imu", imu), ("roads", json.dumps(roads))]:
        assert client.post(url + "/sidecars/" + slot, content=body).status_code == 200
    for location in [False, True]:
        result = client.post(
            url,
            json={
                "provider": "geovision",
                "location": location,
                "telemetry": "csv",
                "roads": True,
                "imu": True,
                "aligned_imu": True,
            },
        )
        assert result.status_code == 200
        for _ in range(600):
            job = client.get(url).json()
            if job["status"] not in ("queued", "processing"):
                break
            time.sleep(0.1)
        assert job["status"] == "complete", job
        row = client.get(url + "/frames/0").json()[1]
        assert row["provider"] == "geovision"
        m = row["measurements"]
        assert "semantic_png" in m and "closeness_png" in m
        assert ("lon" in m["telemetry"]) == location
        events = client.get(url + "/files/events.json").json()
        assert any(
            e["type"] == "braking candidate" for e in events["review_candidates"]
        )
        features = client.get(url + "/files/sites.geojson").json()["features"]
        assert any(f["geometry"] for f in features) == location
        fixes = [
            f["properties"]["t"]
            for f in features
            if f["properties"]["role"] == "recording vehicle"
        ]
        assert fixes == ([0] if location else [])
        if location:
            assert m["match"]["segment"] == "A"
    assert client.delete(url).status_code == 200


def test_missing_privacy_dependency(client, monkeypatch, tmp_path):
    import weights

    monkeypatch.setattr(weights, "ROOT", tmp_path)
    caps = client.get("/capabilities").json()
    assert not caps["open-source"]["available"] and not caps["geovision"]["available"]
    assert not caps["yolo"]["available"]
    assert caps["review"]["plate_blur_requires_opt_in"]
    assert not caps["review"]["ocr_in_worker"]
