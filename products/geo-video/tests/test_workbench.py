import csv
import io
import json
import time
from pathlib import Path

import pytest
from test_api import client  # noqa: F401
from test_media import clip

from analysis_report import Report
from api import jobs
from models import Detection, Options
from vision import yolo
from vision.road_provider import ready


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
        for stage in ("preprocessing", "onnx_graph", "detector_decode"):
            assert summary["stats"]["stages_s"][stage] > 0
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


def test_yolo_selection_and_comparison(client, tmp_path, monkeypatch):  # noqa: F811
    caps = client.get("/capabilities").json()["yolo"]
    assert caps["available"] and "car" in caps["labels"]
    assert caps["modes"] == ["fast", "balanced"]
    data = clip(tmp_path / "test.mp4").read_bytes()
    key = client.post("/videos?ext=mp4", content=data).json()["key"]
    url = "/videos/" + key
    assert (
        client.post(url, json={"provider": "yolo", "mode": "detail"}).status_code == 422
    )
    assert client.post(url, json={"provider": "yolo"}).is_success
    state = done(client, url)
    assert "YOLO11n" in state["model_version"]
    assert state["stages_s"]["onnx_graph"] > 0
    row = client.get(url + "/frames/0").json()[0]
    assert row["provider"] == "yolo" and "semantic_png" not in row["measurements"]
    assert client.post(url + "/compare?provider=yolo").status_code == 422
    assert client.post(url + "/compare?provider=invalid").status_code == 422
    pair = client.post(url + "/compare?provider=open-source").json()
    peer = "/videos/" + pair["key"]
    assert done(client, peer)["options"]["provider"] == "open-source"
    other = client.post(peer + "/compare?provider=yolo").json()
    assert done(client, "/videos/" + other["key"])["options"]["provider"] == "yolo"
    monkeypatch.setattr(yolo, "CHECKPOINT", tmp_path / "missing.onnx")
    assert not client.get("/capabilities").json()["yolo"]["available"]
    assert client.post(peer + "/compare?provider=yolo").status_code == 422
    assert client.post(url, json={"provider": "yolo"}).status_code == 422
    assert client.get(url).json()["status"] == "complete"
    assert len(jobs) == 3


def test_kranj_dashboard_is_not_a_car_track(client):  # noqa: F811
    sample = Path(__file__).resolve().parents[1] / "ui/samples/kranj-dashcam-sample.mp4"
    response = client.post("/videos?ext=mp4", content=sample.read_bytes())
    assert response.is_success
    url = "/videos/" + response.json()["key"]
    try:
        assert client.post(url, json={"mode": "balanced"}).is_success
        assert done(client, url)["frames"] == 157
        rows = client.get(url + "/files/observations.ndjson").text.splitlines()
        observations = [json.loads(row) for row in rows[1:]]
        cars = [
            item["box"]
            for item in observations[132]["detections"]
            if item["label"] == "car"
        ]
        assert any(198 <= x <= 212 and 239 <= r <= 249 for x, _, r, _ in cars)
        assert any(283 <= x <= 293 and 303 <= r <= 312 for x, _, r, _ in cars)
        assert all(
            item["box"][2] - item["box"][0] < 320
            for row in observations
            for item in row["detections"]
            if item["label"] == "car"
        )
    finally:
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


def test_duration_limits(tmp_path):
    from media import InvalidVideo, inspect

    # A sparse variable-rate input exercises the real container duration limit.
    inside = clip(tmp_path / "within.mp4", [0, 90000, 1799 * 90000])
    assert 1799 <= inspect(inside)["duration"] <= 1800
    over = clip(tmp_path / "over.mp4", [0, 90000, 1801 * 90000])
    with pytest.raises(InvalidVideo, match="30 minutes"):
        inspect(over)


def test_lifecycle_without_models(client, monkeypatch, tmp_path):  # noqa: F811
    import cv2
    import onnxruntime

    import api

    def never(*args, **kwargs):
        pytest.fail("Unexpected inference initialization")

    monkeypatch.setattr(onnxruntime, "InferenceSession", never)
    monkeypatch.setattr(cv2, "FaceDetectorYN", None)
    assert client.get("/capabilities").is_success
    response = client.post(
        "/videos?ext=mov", content=clip(tmp_path / "drive.mov").read_bytes()
    )
    key = response.json()["key"]
    assert api.jobs[key].task is None
    assert client.get("/videos/" + key + "/files/source").status_code == 404
    assert client.delete("/videos/" + key).is_success
    assert not api.jobs
