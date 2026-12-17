"""Run each provider in a fresh process on identical continuous held-out footage."""

import argparse
import hashlib
import json
import tempfile
import time
from pathlib import Path

import av
import cv2
import numpy as np

from media import CLOCK, Encoder, inspect
from models import Detection, Options
from worker import run

from .evaluate import pairs
from .kranj import FILE, LABELS, verify

START = 312
END = max(LABELS)


def clip(path):
    verify()
    with av.open(str(FILE)) as src:
        writer = Encoder(
            path,
            {
                "width": 640,
                "height": 360,
                "fps": float(src.streams.video[0].average_rate),
            },
        )
        for index, frame in enumerate(src.decode(video=0)):
            if index < START:
                continue
            if index == START:
                origin = frame.time
            writer.write(
                cv2.resize(frame.to_ndarray(format="bgr24"), (640, 360)),
                round((frame.time - origin) / CLOCK),
            )
            if index == END:
                break
        writer.close()


def displacements(rows):
    # Compare the deployed 0.5 s prediction at 0.2 and 0.4 s using the same linear fit.
    # Forecast center at the second horizon needs the fitted intercept, not the observed box.
    centers = {
        (i, k): np.array([(l + r) / 2, 176 + (t + b) / 2])
        for i, boxes in LABELS.items()
        for k, l, t, r, b in boxes
    }
    possible = 0
    errors = []
    for row in rows:
        i = START + row["frame_index"]
        if i not in LABELS:
            continue
        truth = [(0, l, t + 176, r, b + 176, k) for k, l, t, r, b in LABELS[i]]
        possible += sum((i + 12, g[-1]) in centers for g in truth)
        detections = [Detection.model_validate(d) for d in row["detections"]]
        for d, m in pairs(detections, truth, 0.5):
            if m is None or (i + 12, m[-1]) not in centers or not d.forecast:
                continue
            base = np.array(d.forecast["fit_center_px"])
            delta = np.array(d.forecast["center_px"]) - base
            errors.append(
                [
                    np.linalg.norm(
                        base
                        + delta * s / d.forecast["horizon_s"]
                        - centers[i + step, m[-1]]
                    )
                    for step, s in [(6, 0.2), (12, 0.4)]
                ]
            )
    return {
        "horizon_s": 0.4,
        "eligible": possible,
        "matched_predictions": len(errors),
        "ADE_px": float(np.mean(errors)) if errors else None,
        "FDE_px": float(np.mean(np.array(errors)[:, -1])) if errors else None,
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("provider", choices=("open-source", "geovision", "yolo", "sam3", "sam3.1"))
    p.add_argument("--mode", choices=("balanced", "fast", "detail"), default="balanced")
    args = p.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        source = root / "source"
        clip(source)
        request = {
            "video_id": "kranj",
            "job_id": "replay",
            "options": Options(provider=args.provider, mode=args.mode).model_dump(),
            "metadata": inspect(source),
        }
        start = time.perf_counter()
        stats = run(root, request, lambda **kw: None)
        elapsed = time.perf_counter() - start
        assert stats["frames"] == END - START + 1
        with (root / "observations.ndjson").open() as f:
            next(f)
            predictions = displacements(map(json.loads, f))
        stats.pop("events")
        print(
            json.dumps(
                dict(
                    **stats,
                    mode=args.mode,
                    worker_s=elapsed,
                    worker_fps=stats["frames"] / elapsed,
                    forecast=predictions,
                    source_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),
                ),
                indent=2,
                allow_nan=False,
            )
        )


if __name__ == "__main__":
    main()
