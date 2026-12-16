"""GeoVision road release. All output coordinates refer to the decoded source frame."""

import hashlib
import json
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np
import onnxruntime as ort
from scipy.special import expit

from models import LABELS, Boundary, Detection

from .data import CLASSES
from .provider import LocalVision

CHECKPOINTS = Path(__file__).resolve().parent / "checkpoints" / "road_v2"


def graphs():
    manifest = json.loads((CHECKPOINTS / "manifest.json").read_text())
    result = {}
    for task in ("objects", "lanes", "context"):
        graph = (CHECKPOINTS / (task + ".onnx")).read_bytes()
        if hashlib.sha256(graph).hexdigest() != manifest["sha256"][task]:
            raise ValueError(f"Invalid {task} checkpoint checksum")
        result[task] = graph
    return result, manifest


def ready():
    try:
        graphs()
        return True
    except (ValueError, KeyError, OSError, TypeError):
        return False


def letterbox(image):
    h, w = image.shape[:2]
    scale = 640 / max(h, w)
    dw, dh = max(1, round(w * scale)), max(1, round(h * scale))
    x, y = (640 - dw) // 2, (640 - dh) // 2
    canvas = np.full((640, 640, 3), 114, np.uint8)
    canvas[y : y + dh, x : x + dw] = cv2.resize(image, (dw, dh))
    return cv2.dnn.blobFromImage(canvas, 1 / 255, swapRB=True), (x, y, dw / w, dh / h)


def objects(output, transform, shape, threshold):
    # YOLO11 ONNX emits center xywh in letterboxed pixels and independent class probabilities.
    values = output[0].T
    classes = values[:, 4:].argmax(axis=1)
    confidences = values[np.arange(len(values)), classes + 4]
    active = (confidences >= threshold) & np.isin(
        classes, [k for k, v in LABELS.items() if v in CLASSES]
    )
    centers = values[active, :4].copy()
    centers[:, :2] -= centers[:, 2:] / 2
    dx, dy, sx, sy = transform
    centers = (centers - np.array([dx, dy, 0, 0])) / np.array([sx, sy, sx, sy])
    scores = confidences[active]
    labels = classes[active]
    keep = cv2.dnn.NMSBoxesBatched(
        centers.tolist(), scores.tolist(), labels.tolist(), threshold, 0.5
    )
    result = []
    h, w = shape
    for i in keep[:100]:
        l, t, bw, bh = centers[i]
        l, t, r, b = np.rint(np.clip([l, t, l + bw, t + bh], 0, [w, h, w, h])).astype(
            int
        )
        if l < r and t < b:
            label = LABELS[int(labels[i])]
            result.append(
                Detection(
                    label=label,
                    box=(l, t, r, b),
                    confidence=float(scores[i]),
                    signal="unknown" if label == "traffic light" else None,
                )
            )
    return result


def lane_geometry(prob, road, shape):
    h, w = prob.shape
    height, width = shape

    def pixel(x, y):
        return (
            min(width - 1, int((x + 0.5) * width / w)),
            min(height - 1, int((y + 0.5) * height / h)),
        )

    runs = []
    # Follow connected paint runs a row at a time. A short gap can bridge broken paint.
    for y in range(h - 1, int(0.36 * h), -2):
        candidates = np.flatnonzero((prob[y] >= 0.50) & (road[y] >= 0.35))
        groups = np.split(candidates, np.flatnonzero(np.diff(candidates) > 1) + 1)
        points = [
            int(np.round(np.average(g, weights=prob[y, g])))
            for g in groups
            if 0 < len(g) <= w // 10
        ]
        used = set()
        matches = []
        for i, run in enumerate(runs):
            px, py = run[-1]
            gap = py - y
            if gap > 8:
                continue
            slope = (px - run[-3][0]) / (py - run[-3][1]) if len(run) >= 3 else 0
            for j, x in enumerate(points):
                error = abs(x - (px - slope * gap))
                if error <= 2 + gap * 1.25:
                    matches.append((error, i, j))
        extended = set()
        for _, i, j in sorted(matches):
            if i not in extended and j not in used:
                runs[i].append((points[j], y))
                used.add(j)
                extended.add(i)
        runs.extend([[(x, y)] for j, x in enumerate(points) if j not in used])
    selected = {}
    for run in runs:
        x, b = run[0]
        topx, t = run[-1]
        span = b - t
        if span < 8 or len(run) < 5 or b < h * 0.57:
            continue
        side = "left" if x < w / 2 else "right"
        outward = (x - topx) * (-1 if side == "left" else 1)
        if outward < -2:
            continue
        # Favor consistent, long evidence bounding the camera lane.
        quality = len(run) + 0.20 * b - 0.13 * abs(x - w / 2)
        if side not in selected or quality > selected[side][0]:
            selected[side] = (quality, run)
    bounds = []
    for side, (_, run) in selected.items():
        bounds.append(
            Boundary(
                side=side,
                points=[pixel(x, y) for x, y in reversed(run)],
                confidence=float(np.mean([prob[y, x] for x, y in run])),
                marking="unknown",
            )
        )
    center = []
    if len(selected) == 2:
        left = {y: x for x, y in selected["left"][1]}
        right = {y: x for x, y in selected["right"][1]}
        center = [
            pixel((left[y] + right[y]) / 2, y)
            for y in sorted(left.keys() & right.keys())
            if left[y] < right[y]
        ]
    surface = []
    contours = cv2.findContours(
        (road >= 0.5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
    )[0]
    if contours:
        c = max(contours, key=cv2.contourArea)
        if cv2.contourArea(c) > h * w * 0.015:
            surface = [pixel(x, y) for x, y in cv2.approxPolyDP(c, 0.8, True)[:, 0]]
    return bounds, center, surface


class RoadVision(LocalVision):
    def __init__(self, threshold=0.17):
        blobs, manifest = graphs()
        cfg = ort.SessionOptions()
        cfg.intra_op_num_threads = 2

        def load(name):
            return ort.InferenceSession(
                blobs[name], cfg, providers=["CPUExecutionProvider"]
            )

        self.net = load("context")
        self.detector = load("objects")
        self.segmenter = load("lanes")
        self.version = (
            "SherpAI GeoVision v2 "
            + manifest["sha256"]["objects"][:12]
            + "."
            + manifest["sha256"]["lanes"][:12]
        )
        self.preprocess_s = self.graph_s = 0.0
        self.threshold = threshold
        self.last = self.prev = self.road_history = None

    def infer(self, image):
        self.infer_context(image)
        tick = perf_counter()
        blob, transform = letterbox(image)
        dense = cv2.dnn.blobFromImage(image, 1 / 255, (384, 224), swapRB=False)
        now = perf_counter()
        self.preprocess_s += now - tick
        det = self.detector.run(None, {"images": blob})[0]
        self.road_logits = self.segmenter.run(None, {"image": dense})[0][0]
        self.graph_s += perf_counter() - now
        return objects(det, transform, self.shape, self.threshold)

    def decode(self, t):
        consecutive = self.last is not None and 0 < t - self.last < 0.25
        _, lighting = self.decode_context(t)
        maps = expit(self.road_logits)
        if (
            consecutive
            and self.road_history is not None
            and np.mean(abs(maps[1] - self.road_history[1])) < 0.12
        ):
            maps = 0.80 * maps + 0.20 * self.road_history
        self.road_history = maps
        lane, road = maps
        bounds, center, polygon = lane_geometry(lane, road, self.shape)
        self.paint = (lane >= 0.5).astype(np.uint8)
        self.semantic[self.semantic == 1] = 0
        coarse = cv2.resize(road, (self.semantic.shape[1], self.semantic.shape[0]))
        self.semantic[coarse >= 0.5] = 1
        return bounds, center, polygon, lighting

    def close(self):
        super().close()
        self.detector = self.segmenter = None
