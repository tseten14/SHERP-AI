"""Provider-independent display-space results. Boxes are exclusive xyxy."""

from time import perf_counter
from typing import Annotated, Literal, Protocol

import cv2
import numpy as np
import onnxruntime as ort
from pydantic import BaseModel, ConfigDict, Field, model_validator
from scipy.special import softmax

from temporal import Camera
from weights import verified

LABELS = {
    0: "person",
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
    9: "traffic light",
    11: "stop sign",
    **dict(
        enumerate(
            [
                "bird",
                "cat",
                "dog",
                "horse",
                "sheep",
                "cow",
                "elephant",
                "bear",
                "zebra",
                "giraffe",
            ],
            14,
        )
    ),
}
UNIT = Annotated[float, Field(ge=0, le=1)]
Pixel = Annotated[int, Field(ge=0)]
Point = tuple[Pixel, Pixel]


ProviderName = Literal["open-source", "geovision", "yolo", "sam3", "sam3.1"]


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    mode: Literal["fast", "balanced", "detail"] = "balanced"
    export_labels: bool = True
    export_boxes: bool = True
    export_lanes: bool = True
    export_surface: bool = True
    export_trails: bool = False
    groups: (
        list[
            Literal[
                "vehicles",
                "people",
                "cycles",
                "motorcycles",
                "animals",
                "lights",
                "stop signs",
            ]
        ]
        | None
    ) = Field(default=None, max_length=7)
    provider: ProviderName = "open-source"
    camera: Camera | None = None
    telemetry: Literal["csv", "gpx", "nmea"] | None = None
    roads: bool = False
    imu: bool = False
    imu_offset_s: float = Field(default=0, ge=-86400, le=86400)
    offset_s: float = Field(default=0, ge=-86400, le=86400)
    drift_ppm: float = Field(default=0, ge=-5000, le=5000)
    aligned_imu: bool = False
    acceleration_threshold: float = Field(default=3.5, gt=0, le=100)
    yaw_threshold: float = Field(default=0.6, gt=0, le=10)
    ttc_threshold: float = Field(default=2, gt=0, le=6)
    gap_threshold: float = Field(default=1, gt=0, le=5)
    confidence: UNIT = 0.35
    objects: bool = True
    lanes: bool = True
    surface: bool = True
    faces: bool = True
    vehicles: bool = True
    plates: bool = False
    location: bool = False
    retention: Literal[1, 6, 24] = 1

    @model_validator(mode="after")
    def compatible(self):
        if self.provider != "open-source" and self.mode == "detail":
            raise ValueError("Detail pass requires NanoDet")
        return self


class Detection(BaseModel):
    label: str
    confidence: UNIT
    box: tuple[Pixel, Pixel, Pixel, Pixel]
    track: int | None = None
    first_seen: float | None = None
    trajectory: list[Point] = Field(default_factory=list, max_length=12)
    forecast: dict | None = None
    relative_closeness: UNIT | None = None
    range_estimate: dict | None = None
    closing: dict | None = None
    light_pattern: str | None = None
    signal: Literal["unknown"] | None = None
    outline: list[Point] = Field(default_factory=list, max_length=72)

    @model_validator(mode="after")
    def valid_box(self):
        x, y, r, b = self.box
        if x >= r or y >= b or self.label not in LABELS.values():
            raise ValueError("Invalid detection")
        return self


def is_dashcam_foreground(detection: Detection, width: int, height: int) -> bool:
    """Reject broad, shallow car proposals that run into the dashboard area."""
    left, top, right, bottom = detection.box
    box_width = right - left
    box_height = bottom - top
    if (
        detection.label != "car"
        or detection.confidence >= 0.65
        or bottom < 0.92 * height
        or box_width < 0.55 * width
    ):
        return False
    # A partial hood can look like a very wide car. At night the same
    # proposal can include the windshield, ending at a side of the frame.
    shallow = box_width >= 2.4 * box_height
    # Compare proportions so portrait and landscape footage behave alike.
    # Very weak detections can also prolong an existing hood track.
    side_clipped = (
        detection.confidence < 0.60
        and min(left, width - right) <= 0.08 * width
        and box_width >= 0.65 * width
        and (
            box_width / width >= 0.95 * box_height / height
            or detection.confidence < 0.35
        )
    )
    return shallow or side_clipped


class Boundary(BaseModel):
    side: Literal["left", "right"]
    points: list[Point]
    confidence: UNIT
    marking: Literal["white", "yellow", "unknown"]


class Observation(BaseModel):
    schema_version: Literal["1.0", "1.1"] = "1.1"
    video_id: str
    session_id: str
    provider: str
    model_version: str
    frame_index: Pixel
    timestamp: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    detections: list[Detection]
    image_shift_px: tuple[float, float] | None = None
    boundaries: list[Boundary]
    estimated_center: list[Point]
    surface_candidate: list[Point]
    lighting: list[str]
    events: list[str]
    measurements: dict = Field(default_factory=dict)
    calibration: Literal["unavailable", "supplied"] = "unavailable"


class Provider(Protocol):
    version: str
    capabilities: tuple[str, ...]

    def infer(self, image: np.ndarray) -> list[Detection]: ...
    def close(self) -> None: ...


def letterbox(image):
    h, w = image.shape[:2]
    ratio = 416 / max(h, w)
    nw, nh = max(1, round(w * ratio)), max(1, round(h * ratio))
    x, y = (416 - nw) // 2, (416 - nh) // 2
    canvas = np.zeros((416, 416, 3), np.float32)
    canvas[y : y + nh, x : x + nw] = cv2.resize(image, (nw, nh))
    canvas -= (103.53, 116.28, 123.675)
    canvas /= (57.375, 57.12, 58.395)

    def restore(boxes):
        restored = (boxes - [x, y, x, y]) * [w / nw, h / nh, w / nw, h / nh]
        return np.rint(np.clip(restored, 0, [w, h, w, h])).astype(int)

    return np.ascontiguousarray(canvas.transpose(2, 0, 1)[None]), restore


class NanoDet:
    version = "NanoDet 2022nov / OpenCV Zoo"
    capabilities = tuple(LABELS.values())

    def __init__(self, threshold=0.35, device="CPUExecutionProvider"):
        cfg = ort.SessionOptions()
        cfg.intra_op_num_threads = 2
        cfg.log_severity_level = 3
        self.net = ort.InferenceSession(verified("nanodet"), cfg, providers=[device])
        self.threshold = threshold
        self.preprocess_s = self.graph_s = 0.0

    def infer(self, image):
        started = perf_counter()
        blob, restore = letterbox(image)
        ready_at = perf_counter()
        self.preprocess_s += ready_at - started
        out = self.net.run(None, {"input.1": blob})
        self.graph_s += perf_counter() - ready_at
        return self.decode(out, restore)

    def decode(self, out, restore):
        predictions = []
        for stride, scores, dist in zip((8, 16, 32), out[:3], out[3:], strict=True):
            labels = scores[0].argmax(1)
            conf = scores[0].max(1)
            indices = np.where(
                (conf >= self.threshold) & np.isin(labels, list(LABELS))
            )[0]
            if not len(indices):
                continue
            row, col = np.divmod(indices, 416 // stride)
            centers = np.column_stack((col, row, col, row)) * stride + (stride - 1) / 2
            offsets = softmax(dist[0, indices].reshape(-1, 4, 8), axis=-1) @ np.arange(
                8
            )
            boxes = restore(centers + offsets * stride * [-1, -1, 1, 1])
            for j, box in zip(indices, boxes.tolist()):
                if box[2] > box[0] and box[3] > box[1]:
                    predictions.append((box, float(conf[j]), int(labels[j])))
        if not predictions:
            return []
        boxes, conf, labels = zip(*predictions)
        keep = cv2.dnn.NMSBoxesBatched(
            [[x, y, r - x, b - y] for x, y, r, b in boxes],
            conf,
            # Competing bus, truck and car predictions share an NMS group.
            [2 if label in (2, 5, 7) else label for label in labels],
            self.threshold,
            0.5,
        )
        return [
            Detection(
                label=LABELS[labels[j]],
                confidence=round(conf[j], 5),
                box=boxes[j],
                signal="unknown" if labels[j] == 9 else None,
            )
            for j in keep[:120]
        ]

    def close(self):
        self.net = None


class DetailNanoDet(NanoDet):
    """Add an enlarged center view. Reject edge-clipped candidates before joint NMS."""

    version = NanoDet.version + " + center crop"

    def infer(self, image):
        detections = super().infer(image)
        h, w = image.shape[:2]
        x, y = w // 4, h // 4
        if min(x, y) < 2:
            return detections
        for d in super().infer(image[y : h - y, x : w - x]):
            l, t, r, b = d.box
            if l > 1 and t > 1 and r < w - 2 * x - 1 and b < h - 2 * y - 1:
                d.box = l + x, t + y, r + x, b + y
                detections.append(d)
        if not detections:
            return []
        groups = {label: i for i, label in enumerate(LABELS.values())}
        keep = cv2.dnn.NMSBoxesBatched(
            [[l, t, r - l, b - t] for l, t, r, b in (d.box for d in detections)],
            [d.confidence for d in detections],
            [
                groups["car" if d.label in ("truck", "bus") else d.label]
                for d in detections
            ],
            self.threshold,
            0.45,
        )
        return [detections[j] for j in keep[:120]]
