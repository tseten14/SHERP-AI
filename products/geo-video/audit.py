"""Repeat surveys of observation sites, never asserted object locations."""

import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from telemetry import xy


def site(kind, sample, matched, video, t, index, score):
    coords = [sample["lon"], sample["lat"]] if sample and "lon" in sample else None
    date = None
    if coords and sample.get("source") in ("gpx", "nmea") and "source_time" in sample:
        date = datetime.fromtimestamp(sample["source_time"], UTC).isoformat(
            timespec="milliseconds"
        )
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": coords} if coords else None,
        "properties": {
            "kind": kind,
            "role": "camera observation only",
            "accuracy_m": sample.get("accuracy_m") if coords else None,
            "source": sample["source"] if coords else None,
            "match": matched,
            "first_observed_utc": date,
            "last_observed_utc": date,
            "count": 1,
            "start": t,
            "end": t,
            "max_score": score,
            "evidence": [{"video": video, "frame": index, "time": t}],
        },
    }


def combine(a, b, across=False):
    p, q = a["properties"], b["properties"]
    if p["kind"] != q["kind"]:
        return False
    if not across and q["start"] - p["end"] > 1.5:
        return False
    if a["geometry"] and b["geometry"]:
        distance = np.linalg.norm(
            xy(a["geometry"]["coordinates"], b["geometry"]["coordinates"])
        )
        if distance > (8 if across else 20):
            return False
        if across and any(
            s["accuracy_m"] is None or s["accuracy_m"] > 10 for s in [p, q]
        ):
            return False
        if p["match"] and q["match"] and p["match"]["segment"] != q["match"]["segment"]:
            return False
    elif across or bool(a["geometry"]) != bool(b["geometry"]):
        return False
    for key, select in [("first_observed_utc", min), ("last_observed_utc", max)]:
        known = [item[key] for item in (p, q) if item.get(key)]
        p[key] = select(known) if known else None
    p["count"] += q["count"]
    p["max_score"] = max(p["max_score"], q["max_score"])
    if across:
        p["evidence"].extend(q["evidence"])
    else:
        p["end"] = q["end"]
        if len(p["evidence"]) < 3:
            p["evidence"].extend(q["evidence"])
    return True


class Audit:
    def __init__(self, video):
        self.video = video
        self.features = []
        self.recent = {}

    def observe(self, obs, sample, match):
        candidates = [
            (d.label, d.confidence, d.track)
            for d in obs.detections
            if d.label in ("traffic light", "stop sign")
        ]
        candidates.extend(
            (line.side + " paint", line.confidence, None) for line in obs.boundaries
        )
        for kind, score, track in candidates:
            f = site(
                kind, sample, match, self.video, obs.timestamp, obs.frame_index, score
            )
            key = (kind, track)
            if key not in self.recent or not combine(self.recent[key], f):
                self.features.append(f)
                self.recent[key] = f
        if obs.frame_index % 1024 == 0:
            self.recent = {
                k: v
                for k, v in self.recent.items()
                if obs.timestamp - v["properties"]["end"] <= 1.5
            }


def export(path, audit, timeline, matcher, *, last_frame_s):
    with path.open("w") as file:
        file.write('{"type":"FeatureCollection","features":[')
        first = True

        def write(item):
            nonlocal first
            if not first:
                file.write(",")
            json.dump(item, file, allow_nan=False)
            first = False

        if timeline:
            if matcher:
                matcher.last = None
            for sample in timeline.samples:
                # The log can span a much longer trip than the selected clip.
                # Filter aligned times before matching or serializing raw fixes.
                if sample["t"] > last_frame_s:
                    break
                if sample["t"] < 0 or "lon" not in sample:
                    continue
                props = {
                    **sample,
                    "role": "recording vehicle",
                    "source": timeline.source,
                    "match": matcher.match(sample) if matcher else None,
                }
                write(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "Point",
                            "coordinates": [sample["lon"], sample["lat"]],
                        },
                        "properties": props,
                    }
                )
        for f in audit.features:
            write(f)
        file.write("]}")


def repeat(files):
    result = []
    for filename in files:
        for f in json.loads(Path(filename).read_text())["features"]:
            if f["properties"]["role"] != "camera observation only":
                continue
            if not any(combine(other, f, True) for other in result):
                result.append(f)
    return {"type": "FeatureCollection", "features": result}


if __name__ == "__main__":
    import sys

    print(json.dumps(repeat(sys.argv[1:]), allow_nan=False))
