"""Local inference only, no training dependencies required."""

import hashlib
import json
from time import perf_counter

import cv2
import numpy as np
import onnxruntime as ort
from scipy.special import expit, softmax

from models import Boundary, Detection

from .data import CLASSES, LAB, WEATHER, H, W


def model_bytes(variant=None):
    manifest = json.loads((LAB / "release.json").read_text())
    name = variant or manifest["selected"]
    if not name.isidentifier() or not (LAB / name).resolve().is_relative_to(LAB):
        raise ValueError("Invalid run")
    graph = (LAB / name / "model.onnx").read_bytes()
    digest = hashlib.sha256(graph).hexdigest()
    if not any(
        row["run"] == name and row["onnx_sha256"] == digest
        for row in manifest["variants"]
    ):
        raise ValueError("Invalid checkpoint checksum")
    return graph, digest


def ready():
    try:
        model_bytes()
    except (OSError, ValueError, KeyError, TypeError):
        return False
    return True


class LocalVision:
    capabilities = CLASSES

    def __init__(self, threshold=0.17, *, variant=None):
        graph, digest = model_bytes(variant)
        cfg = ort.SessionOptions()
        cfg.intra_op_num_threads = 2
        self.net = ort.InferenceSession(graph, cfg, providers=["CPUExecutionProvider"])
        self.version = "SherpAI GeoVision v1 experimental " + digest[:12]
        self.threshold = threshold
        self.preprocess_s = self.graph_s = 0.0
        self.last = None
        self.prev = None

    def infer_context(self, image):
        started = perf_counter()
        h, w = image.shape[:2]
        blob = (
            cv2.resize(image, (W, H)).transpose(2, 0, 1)[None].astype(np.float32) / 255
        )
        ready_at = perf_counter()
        self.preprocess_s += ready_at - started
        det, sem, lane, near, sky = self.net.run(None, {"image": blob})
        self.graph_s += perf_counter() - ready_at
        self.dense = sem[0], lane[0], near[0], expit(sky[0])
        self.shape = h, w
        return det[0]

    def infer(self, image):
        h, w = image.shape[:2]
        grid = self.infer_context(image)
        prob = softmax(grid[5:], axis=0)
        confidence = expit(grid[0]) * prob.max(0)
        boxes = []
        scores = []
        labels = []
        for y, x in zip(*np.where(confidence >= self.threshold)):
            a, b = expit(grid[1:3, y, x])
            bw, bh = np.exp(np.clip(grid[3:5, y, x], -6, 2)) / 8
            u, v = (x + a) * 8 / W, (y + b) * 8 / H
            l, t, r, b = (
                np.rint(
                    np.clip([u - bw / 2, v - bh / 2, u + bw / 2, v + bh / 2], 0, 1)
                    * [w, h, w, h]
                )
                .astype(int)
                .tolist()
            )
            if r <= l or b <= t:
                continue
            boxes.append([l, t, r - l, b - t])
            scores.append(float(confidence[y, x]))
            labels.append(int(prob[:, y, x].argmax()))
        output = []
        if boxes:
            for i in cv2.dnn.NMSBoxesBatched(
                boxes, scores, labels, self.threshold, 0.4
            )[:80]:
                x, y, bw, bh = boxes[i]
                output.append(
                    Detection(
                        box=(x, y, x + bw, y + bh),
                        confidence=round(scores[i], 5),
                        label=CLASSES[labels[i]],
                        signal="unknown" if labels[i] == 6 else None,
                    )
                )
        return output

    def decode_context(self, t):
        current = self.dense
        if self.last is not None and 0 < t - self.last < 0.3:
            current = tuple(
                (1 - alpha) * a + alpha * b
                for a, b, alpha in zip(current, self.prev, (0.22, 0.22, 0.28, 0.7))
            )
        self.prev = current
        self.last = t
        sem, lanes, near, sky = current
        self.semantic = sem.argmax(0).astype(np.uint8)
        self.closeness = near
        self.conditions = {label: round(float(p), 3) for label, p in zip(WEATHER, sky)}
        lighting = [name for name, p in self.conditions.items() if p >= 0.72]
        if "day" in lighting and "night" in lighting:
            lighting = [name for name in lighting if name not in ("day", "night")]

        return lanes, lighting or ["unknown"]

    def decode(self, t):
        lanes, lighting = self.decode_context(t)
        h, w = self.shape

        def pixel(x, y):
            return (
                min(w - 1, int((x + 0.5) * w / (W // 2))),
                min(h - 1, int((y + 0.5) * h / (H // 2))),
            )

        prob = softmax(lanes, axis=0)
        self.paint = lanes.argmax(0)
        bounds = []
        rows = []
        for k, side in enumerate(["left", "right"], 1):
            runs = [{}]
            for y, row in enumerate(prob[k]):
                x = int(row.argmax())
                if row[x] < 0.6:
                    continue
                if runs[-1]:
                    last = next(reversed(runs[-1]))
                    if y - last > 2 or abs(runs[-1][last] - x) > 6:
                        runs.append({})
                runs[-1][y] = x
            run = max(runs, key=len)
            if len(run) < 5:
                run = {}
            rows.append(run)
            if run:
                bounds.append(
                    Boundary(
                        side=side,
                        points=[pixel(x, y) for y, x in run.items()],
                        confidence=float(
                            np.mean([prob[k, y, x] for y, x in run.items()])
                        ),
                        marking="unknown",
                    )
                )
        center = [
            pixel((rows[0][y] + rows[1][y]) / 2, y)
            for y in sorted(rows[0].keys() & rows[1].keys())
            if rows[0][y] < rows[1][y]
        ]
        contours = cv2.findContours(
            (self.semantic == 1).astype(np.uint8),
            cv2.RETR_EXTERNAL,
            cv2.CHAIN_APPROX_SIMPLE,
        )[0]
        surface = []
        if contours:
            c = max(contours, key=cv2.contourArea)
            if cv2.contourArea(c) > 50:
                surface = [pixel(x, y) for x, y in cv2.approxPolyDP(c, 1, True)[:, 0]]
        return bounds, center, surface, lighting or ["unknown"]

    def close(self):
        self.net = None
