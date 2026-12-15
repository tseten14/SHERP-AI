import csv
import io
import json
import time

import pytest
from test_api import client  # noqa: F401
from test_media import clip

from analysis_report import Report
from api import jobs
from models import Detection, Options
from vision.provider import ready


def done(client, url):  # noqa: F811
    for _ in range(600):
        status = client.get(url).json()
        if status["status"] not in ("queued", "processing"):
            assert status["status"] == "complete", status
            return status
        time.sleep(0.1)
    pytest.fail("Worker did not finish")


def test_profiles(client, tmp_path):  # noqa: F811
    url = (
        "/videos/"
        + client.post(
            "/videos?ext=mp4", content=clip(tmp_path / "clip.mp4").read_bytes()
        ).json()["key"]
    )
    assert client.post(url + "/compare").status_code == 409
    assert (
        client.post(url, json={"mode": "detail", "provider": "geovision"}).status_code
        == 422
    )
    for mode in ["detail", "fast", "balanced"]:
        assert (
            client.post(url, json={"mode": mode, "export_boxes": False}).status_code
            == 200
        )
        status = done(client, url)
        assert status["storage_bytes"] > status["metadata"]["bytes"]
        summary = client.get(url + "/files/summary.json").json()
        assert (
            summary["options"]["mode"] == mode and "location" not in summary["metadata"]
        )
        assert summary["stats"]["stages_s"]["decode"] > 0
        data = client.get(url + "/files/frames.csv").text
        assert url.split("/")[-1] not in data
        rows = list(csv.DictReader(io.StringIO(data)))
        assert len(rows) == status["frames"]
        assert (
            sum(len(json.loads(r["detections_xyxy"])) for r in rows)
            == summary["detections"]
        )
        if mode == "detail":
            assert client.post(url + "/compare").status_code == 422
    if ready():
        pair = client.post(url + "/compare").json()
        other = "/videos/" + pair["key"]
        assert (
            pair["job_id"] != status["job_id"]
            and pair["video_id"] == status["video_id"]
        )
        assert jobs[pair["key"]].folder.joinpath("source").stat().st_nlink == 2
        assert done(client, other)["options"]["provider"] == "geovision"
        assert client.delete(other).is_success
    assert client.delete(url + "/results").json()["status"] == "ready"
    assert client.get(url + "/files/summary.json").status_code == 404
    assert client.get(url + "/index").json() == []
    assert client.delete(url).is_success


def test_summary_tracks_once(tmp_path):
    from types import SimpleNamespace

    d = Detection(
        label="car", confidence=0.8, box=(1, 2, 22, 24), track=1, first_seen=0
    )
    report = Report(
        tmp_path,
        {"metadata": {"duration": 2, "fps": 30}, "options": Options().model_dump()},
    )
    for i in range(50):
        report.add(
            SimpleNamespace(
                timestamp=round(i / 30, 3),
                detections=[d],
                measurements={},
                session_id="abc",
                frame_index=i,
                model_version="test",
                boundaries=[],
                events=[],
                lighting=[],
            )
        )
    report.finish({}, [])
    row = json.loads((tmp_path / "summary.json").read_text())
    assert row["unique_tracks"] == {"car": 1} and row["detections"] == 50
    assert len(row["bands"]["Vehicles"]) == 1000
    assert sum(row["bands"]["Vehicles"]) == 50
