"""Post-selection validation ablation and stratified recall. No tuning on test."""

import json
from collections import Counter

import cv2

from models import NanoDet

from .data import WEATHER
from .evaluate import evaluate, pairs, samples
from .provider import LocalVision


def stratify(model):
    hits = Counter()
    totals = Counter()
    for _, _, image, boxes, (_, _, _, flags) in samples("test"):
        tags = ["all"] + [name for name, flag in zip(WEATHER, flags) if flag]
        if len(boxes) >= 4:
            tags.append("four_or_more")
        observed = [d for d in model.infer(image) if d.confidence >= 0.35]
        matched = {m for _, m in pairs(observed, boxes, 0.5) if m is not None}
        for box in boxes:
            groups = tags.copy()
            k, _x, y, _r, b, _ = box
            if k == 3 and b - y < 20:
                groups.append("short_person")
            if k == 7 and b - y < 20:
                groups.append("small_stop_sign")
            totals.update(groups)
            if box in matched:
                hits.update(groups)
    model.close()
    return {key: {"truth": n, "recall": hits[key] / n} for key, n in totals.items()}


if __name__ == "__main__":
    cv2.setNumThreads(1)
    print(
        json.dumps(
            {
                "validation": {
                    k: evaluate(True, "validation", variant=k)
                    for k in ("shared", "specialists")
                },
                "test_raw_recall_at_035": {
                    "nano": stratify(NanoDet(0.17)),
                    "geovision": stratify(LocalVision(0.17)),
                },
            },
            indent=2,
            allow_nan=False,
        )
    )
