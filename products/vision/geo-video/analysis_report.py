"""Bounded review indexes. The streaming CSV and NDJSON retain every frame."""

import csv
import json
from collections import Counter

CATEGORIES = {
    "car": "Vehicles",
    "bus": "Vehicles",
    "truck": "Vehicles",
    "motorcycle": "Motorcycles",
    "person": "People",
    "bicycle": "Cycles",
    "traffic light": "Lights",
    "stop sign": "Stop signs",
}


class Report:
    def __init__(self, root, header):
        self.root = root
        self.header = header
        self.stream = (root / "frames.csv").open("w", newline="")
        self.csv = csv.writer(self.stream)
        self.csv.writerow(
            [
                "session",
                "frame",
                "seconds",
                "model",
                "detections_xyxy",
                "boundaries",
                "lighting",
                "telemetry",
                "cues",
            ]
        )
        self.tracks = {}
        self.counts = Counter()
        self.histogram = [0] * 10
        self.score = self.detections = self.located = self.lanes = 0
        self.nominal = 1 / max(1, header["metadata"].get("fps", 20))
        self.width = max(
            self.nominal,
            header["metadata"]["duration"] / 900,
        )
        self.bands = {}
        self.last = None

    def mark(self, name, t):
        bits = self.bands.setdefault(name, bytearray(1000))
        # Millisecond PTS quantization can otherwise split continuous 30 fps tracks.
        pos = t / self.width
        bits[min(999, round(pos) if self.width == self.nominal else int(pos))] = 1

    def add(self, obs):
        t = obs.timestamp
        detections = []
        for d in obs.detections:
            detections.append([d.track, d.label, d.confidence, *d.box])
            self.score += d.confidence
            self.histogram[min(9, int(d.confidence * 10))] += 1
            self.detections += 1
            group = CATEGORIES.get(d.label, "Animals")
            self.mark(group, t)
            # Tracker allocates increasing IDs. Count only a track's first observation.
            if d.first_seen == t:
                self.counts[d.label] += 1
            if d.track in self.tracks or len(self.tracks) < 10000:
                entry = self.tracks.setdefault(
                    d.track,
                    {
                        "id": d.track,
                        "label": d.label,
                        "start": t,
                        "first": obs.frame_index,
                        "samples": 0,
                        "score": 0,
                    },
                )
                entry.update(
                    end=t,
                    last=obs.frame_index,
                    samples=entry["samples"] + 1,
                    score=entry["score"] + d.confidence,
                )
        if obs.boundaries:
            self.lanes += 1
            self.mark("Lanes", t)
        sensor = obs.measurements.get("telemetry", {})
        if "lon" in sensor:
            self.mark("GPS", t)
            self.located += 1
        if self.last is not None and obs.lighting != self.last:
            self.mark("Conditions", t)
        self.last = obs.lighting
        if obs.events:
            self.mark("Events", t)
        self.csv.writerow(
            [
                obs.session_id,
                obs.frame_index,
                t,
                obs.model_version,
                json.dumps(detections),
                json.dumps([line.model_dump() for line in obs.boundaries]),
                json.dumps(obs.lighting),
                json.dumps(sensor),
                json.dumps(obs.events),
            ]
        )

    def finish(self, stats, candidates):
        self.stream.close()
        for item in candidates:
            self.mark("Events", item["start"])
        for track in self.tracks.values():
            track["mean"] = round(track.pop("score") / track["samples"], 4)
        result = {
            **self.header,
            "stats": stats,
            "unique_tracks": self.counts,
            "detections": self.detections,
            "mean_score": self.score / self.detections if self.detections else None,
            "confidence_bins": self.histogram,
            "frames_with_position": self.located,
            "frames_with_boundaries": self.lanes,
            "event_candidates": candidates,
            "bin_seconds": self.width,
            "bands": {k: list(v) for k, v in self.bands.items()},
            "catalog_truncated": sum(self.counts.values()) > len(self.tracks),
            "limitations": [
                "Temporary tracks may fragment or swap.",
                "Coordinates refer to the camera.",
                "No validated damage, signal violation, or incident determination.",
                "Review all blurring before sharing.",
            ],
        }
        for name, data in [
            ("summary.json", result),
            ("tracks.json", list(self.tracks.values())),
        ]:
            (self.root / name).write_text(json.dumps(data, allow_nan=False))
