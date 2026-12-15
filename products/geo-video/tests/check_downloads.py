"""Check exported data from tests/workbench.mjs, including all decoded PTS."""

import csv
import json
import sys
from pathlib import Path

import av


def verify(folder):
    report = json.loads((folder / "report.json").read_text())
    with (folder / "frames.csv").open() as stream:
        table = list(csv.DictReader(stream))
    with (folder / "frames.ndjson").open() as stream:
        header = json.loads(next(stream))
        data = list(map(json.loads, stream))
    assert len(data) == len(table) == report["stats"]["frames"] == 157
    assert header["options"] == report["options"]
    assert header["options"]["faces"] and header["options"]["vehicles"]
    assert "location" not in header["metadata"]
    assert not header["options"]["location"]
    assert all(
        f["geometry"] is None
        for f in json.loads((folder / "survey.geojson").read_text())["features"]
    )
    with av.open(str(folder / "result.mp4")) as video:
        assert (
            not video.streams.audio
            and video.streams.video[0].codec_context.name == "h264"
        )
        assert all("location" not in k.lower() for k in video.metadata)
        for i, (frame, row, flat) in enumerate(
            zip(video.decode(video=0), data, table, strict=True)
        ):
            assert not frame.is_corrupt
            assert (
                frame.width == header["metadata"]["width"]
                and frame.height == header["metadata"]["height"]
            )
            assert i == row["frame_index"] == int(flat["frame"])
            assert abs(frame.time - row["timestamp"]) <= 1 / 90000
            assert float(flat["seconds"]) == row["timestamp"]
            assert "lon" not in row["measurements"].get("telemetry", {})
    sites = json.loads((folder / "checked.geojson").read_text())["features"]
    assert sites[0]["properties"]["review_status"] == "Confirmed by reviewer"
    assert sites[0]["properties"]["match"]["segment"] == "test"
    assert sites[0]["properties"]["accuracy_m"] == 5
    print(
        "All 157 H.264 timestamps, CSV, NDJSON, privacy settings and reviewed sites agree"
    )


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
