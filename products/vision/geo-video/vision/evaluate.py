"""Compare raw AP and tracked identities. Always score both providers on identical pixels."""

import json
import sys
import time
from collections import Counter, defaultdict

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

from models import DetailNanoDet, NanoDet, Options
from scene import Road
from tracking import ImageMotion, Tracker, iou
from worker import peak_mb

from .data import CLASSES, FRAMES, MASKS, SPLITS, H, W, scene
from .kranj import footage
from .provider import LocalVision


def average_precision(rows, n):
    if not rows:
        return 0.0
    ranked = sorted(rows, key=lambda r: -r[0])
    tp = np.cumsum([hit for _, hit in ranked])
    p = tp / np.arange(1, len(tp) + 1)
    return float(
        np.mean([p[tp / n >= level].max(initial=0) for level in np.linspace(0, 1, 101)])
    )


def pairs(observed, truth, threshold):
    used = set()
    for d in sorted(observed, key=lambda d: -d.confidence):
        choices = [
            (float(iou(np.asarray(d.box), np.array(row[1:5]))), j)
            for j, row in enumerate(truth)
            if j not in used and CLASSES[row[0]] == d.label
        ]
        best, j = max(choices, default=(-1, None))
        if best >= threshold:
            used.add(j)
        yield d, truth[j] if best >= threshold else None


def samples(split):
    if split == "kranj":
        for t, image, boxes in footage():
            yield int(t >= 14), t, image, boxes, None
    else:
        for drive in SPLITS[split]:
            for i in range(FRAMES):
                image, seg, lane, depth, weather, boxes = scene(drive, i)
                yield drive, i / 10, image, boxes, (seg, lane, depth, weather)


def evaluate(custom, split, variant=None, detail=False):
    model = (
        LocalVision(0.17, variant=variant)
        if custom
        else (DetailNanoDet if detail else NanoDet)(0.17)
    )
    sequence = None
    gt = Counter()
    totals = Counter()
    found = Counter()
    matches = Counter()
    prev = {}
    switches = 0
    aps = defaultdict(list)
    times = []
    road_scores = []
    lane_scores = []
    depth_errors = []
    weather_hits = []
    confusion = np.zeros((6, 6), int)
    boundary = []
    thresholds = np.linspace(0.5, 0.95, 10)
    begin = time.perf_counter()
    for drive, t, img, boxes, dense in samples(split):
        if sequence != drive:
            sequence = drive
            tracker = Tracker(0.35)
            motion = ImageMotion()
            road = Road()
            if custom:
                model.last = None
        start = time.perf_counter()
        raw = model.infer(img)
        times.append(time.perf_counter() - start)
        result = model.decode(t) if custom else road.analyze(img, t, raw, Options())
        if split == "kranj":
            raw = [
                d for d in raw if d.label == "car" and (d.box[0] + d.box[2]) / 2 < 360
            ]
        tracks = tracker.update(raw, t, motion.estimate(img, t))
        for k, l, top, r, b, _ in boxes:
            gt[CLASSES[k]] += 1
            if (r - l) * (b - top) < 1024:
                gt["small"] += 1
        for idx, th in enumerate(thresholds):
            for d, hit in pairs(raw, boxes, th):
                aps[idx, d.label].append((d.confidence, hit is not None))
        for d, hit in pairs(tracks, boxes, 0.5):
            totals[d.label] += 1
            if hit is None:
                continue
            found[d.label] += 1
            _, l, top, r, b, track = hit
            if (r - l) * (b - top) < 1024:
                found["small"] += 1
            key = (drive, track)
            pred = (drive, d.track)
            matches[key, pred] += 1
            switches += prev.get(key, pred) != pred
            prev[key] = pred
        if dense:
            seg, lane, depth, weather = dense
            lines, _, poly, _ = result
            pred = np.zeros((H, W), np.uint8)
            if poly:
                cv2.fillPoly(pred, [np.array(poly, np.int32)], 1)
            lane_pred = np.zeros_like(pred)
            for line in lines:
                cv2.polylines(
                    lane_pred, [np.asarray(line.points, np.int32)], False, 1, 3
                )

            def overlap(a, b):
                return np.logical_and(a, b).sum() / max(1, np.logical_or(a, b).sum())

            road_scores.append(overlap(pred, seg == 1))
            lane_scores.append(overlap(lane_pred, lane > 0))
            if custom:
                decoded = cv2.resize(
                    model.semantic, (W, H), interpolation=cv2.INTER_NEAREST
                )
                confusion += np.bincount(
                    (seg * 6 + decoded).ravel(), minlength=36
                ).reshape(6, 6)
                depth_errors.append(
                    abs(cv2.resize(model.closeness, (W, H)) - depth).mean()
                )
                weather_hits.append(
                    (
                        (np.array(list(model.conditions.values())) >= 0.5) == weather
                    ).mean()
                )
                boundary.append(
                    overlap(
                        cv2.Canny(seg * 40, 10, 30), cv2.Canny(decoded * 40, 10, 30)
                    )
                )
    seconds = time.perf_counter() - begin
    model.close()
    ids = list({a for a, _ in matches})
    keys = list({b for _, b in matches})
    idtp = 0
    if ids:
        matrix = np.array([[matches[a, b] for b in keys] for a in ids])
        idtp = int(matrix[linear_sum_assignment(matrix, maximize=True)].sum())
    small = gt.pop("small", 0)
    scores = {
        k: [average_precision(aps[i, k], n) for i in range(10)] for k, n in gt.items()
    }
    result = {
        "frames": len(times),
        "fps": len(times) / seconds,
        "inference_ms": np.mean(times) * 1000,
        "peak_mib": peak_mb(),
        "mAP50": np.mean([v[0] for v in scores.values()]),
        "mAP50_95": np.mean(list(scores.values())),
        "classes": {
            k: {
                "truth": gt[k],
                "AP50": scores[k][0],
                "precision": found[k] / totals[k] if totals[k] else None,
                "recall": found[k] / gt[k],
            }
            for k in gt
        },
        "recall_small": found["small"] / small if small else None,
        "id_switches": switches,
        "IDF1": 2 * idtp / (sum(gt.values()) + sum(totals.values())),
    }
    if road_scores:
        result.update(surface_iou=np.mean(road_scores), lane_iou=np.mean(lane_scores))
    if boundary:
        diag = confusion.diagonal()
        result.update(
            pixel_accuracy=diag.sum() / confusion.sum(),
            boundary_iou=np.mean(boundary),
            iou=dict(zip(MASKS, diag / (confusion.sum(0) + confusion.sum(1) - diag))),
            weather_bit_accuracy=np.mean(weather_hits),
            relative_mae=float(np.mean(depth_errors)),
        )
        result["miou"] = np.mean(list(result["iou"].values()))
    return result


if __name__ == "__main__":
    cv2.setNumThreads(1)
    print(
        json.dumps(
            {
                s: evaluate(
                    sys.argv[1] == "geovision", s, detail=sys.argv[1] == "detail"
                )
                for s in ["test", "shift", "kranj"]
            },
            indent=2,
            allow_nan=False,
        )
    )
