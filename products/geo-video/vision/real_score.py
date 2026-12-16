"""Compare the deployed ONNX models on disjoint, labeled frames at the player operating point."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np

from models import LABELS
from tracking import ImageMotion, Tracker

from .data import CLASSES
from .evaluate import average_precision, pairs
from .kranj import footage
from .provider import LocalVision
from .road_provider import RoadVision


def score_objects(model, data):
    stats = defaultdict(Counter)
    ranked = defaultdict(list)
    for image in sorted((data / "objects/images/test").glob("*.jpg")):
        img = cv2.imread(str(image))
        h, w = img.shape[:2]
        truth = []
        for row in (
            (data / "objects/labels/test" / (image.stem + ".txt"))
            .read_text()
            .splitlines()
        ):
            c, x, y, bw, bh = map(float, row.split())
            label = LABELS.get(int(c))
            if label in CLASSES:
                truth.append(
                    (
                        CLASSES.index(label),
                        (x - bw / 2) * w,
                        (y - bh / 2) * h,
                        (x + bw / 2) * w,
                        (y + bh / 2) * h,
                        0,
                    )
                )
                stats[label]["truth"] += 1
        for d, gt in pairs(model.infer(img), truth, 0.5):
            ranked[d.label].append((d.confidence, gt is not None))
            if d.confidence >= 0.35:
                stats[d.label]["pred"] += 1
                stats[d.label]["tp"] += int(gt is not None)
    return {
        k: dict(v, ap50_above_floor=average_precision(ranked[k], v["truth"]))
        for k, v in stats.items()
        if v["truth"]
    }


def score_cars(model):
    truth_count = pred_count = matches = 0
    ranked = []
    last = None
    for t, image, truth in footage():
        if last is None or t - last > 0.4:
            motion = ImageMotion()
            tracker = Tracker(0.35)
        last = t
        raw = [
            d
            for d in model.infer(image)
            if d.label == "car" and (d.box[0] + d.box[2]) / 2 < 360
        ]
        ranked.extend((d.confidence, b is not None) for d, b in pairs(raw, truth, 0.5))
        tracks = tracker.update(raw, t, motion.estimate(image, t))
        matches += sum(b is not None for d, b in pairs(tracks, truth, 0.5))
        truth_count += len(truth)
        pred_count += len(tracks)
    return {
        "truth": truth_count,
        "pred": pred_count,
        "matches": matches,
        "raw_AP50": average_precision(ranked, truth_count),
    }


def score_paint(model, root, real):
    split = json.loads((root / "lane-split.json").read_text())
    counts = np.zeros((2, 2), dtype=np.int64)
    line_pixels = supported = frames_with_lines = 0
    tolerance = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    for name in split["test"]:
        with np.load(root / "lanes" / (Path(name).name + ".npz")) as data:
            img = data["image"].copy()
            truth = np.stack([data["lane"] >= 128, data["road"] >= 128])
        model.last = None
        model.infer(img)
        bounds, _, _, _ = model.decode(0)
        drawn = np.zeros_like(truth[0], dtype=np.uint8)
        for line in bounds:
            points = np.int32(
                np.asarray(line.points)
                * [drawn.shape[1] / img.shape[1], drawn.shape[0] / img.shape[0]]
            )
            cv2.polylines(drawn, [points], False, 1, 1)
        frames_with_lines += bool(bounds)
        line_pixels += int(drawn.sum())
        near_paint = cv2.dilate(truth[0].astype(np.uint8), tolerance)
        supported += int((near_paint & drawn).sum())
        if real:
            pred = model.road_history >= 0.5
        else:
            pred = np.stack(
                [
                    cv2.resize(
                        np.uint8(mask), (192, 112), interpolation=cv2.INTER_NEAREST
                    )
                    > 0
                    for mask in (model.paint > 0, model.semantic == 1)
                ]
            )
        counts[:, 0] += (truth & pred).sum(axis=(1, 2))
        counts[:, 1] += (truth | pred).sum(axis=(1, 2))
    return {
        "lane_road_iou": (counts[:, 0] / counts[:, 1]).tolist(),
        "boundary_pixels": line_pixels,
        "boundary_pixels_within_two_cells_of_paint": supported,
        "frames_with_boundaries": frames_with_lines,
        "frames": len(split["test"]),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("data", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument(
        "--reference-detector",
        type=Path,
        help="Optional upstream YOLO11n ONNX for the object-only transfer baseline",
    )
    args = p.parse_args()
    cv2.setNumThreads(1)
    scores = {}
    for key, cls in [("v1", LocalVision), ("v2", RoadVision)]:
        model = cls()
        scores[key] = {
            "objects": score_objects(model, args.data),
            "kranj": score_cars(model),
            **score_paint(model, args.data, key == "v2"),
        }
        model.close()
    if args.reference_detector:
        import onnxruntime as ort

        model = RoadVision()
        cfg = ort.SessionOptions()
        cfg.intra_op_num_threads = 2
        model.detector = ort.InferenceSession(
            str(args.reference_detector), cfg, providers=["CPUExecutionProvider"]
        )
        scores["upstream_yolo11n"] = {
            "objects": score_objects(model, args.data),
            "kranj": score_cars(model),
        }
        model.close()
    args.output.write_text(json.dumps(scores, indent=2))
