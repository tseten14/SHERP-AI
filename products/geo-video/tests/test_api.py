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
