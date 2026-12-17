"""Meta SAM 3 dashcam detector via the shared cv-scan SAM service."""

from __future__ import annotations

import sys
from hashlib import sha256
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np

from models import Detection, LABELS

_BACKEND = Path(__file__).resolve().parents[2] / "cv-scan-satellite" / "backend"
if _BACKEND.is_dir() and str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

_SAM3_SHA = sha256(b"facebook/sam3-dashcam").hexdigest()[:12]
_ALLOWED = set(LABELS.values())


def _release_inference_memory() -> None:
    import gc

    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        elif hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            torch.mps.empty_cache()
    except Exception:
        return


def _plausible_road_box(
    label: str, box: tuple[int, int, int, int], width: int, height: int
) -> bool:
    """Drop sky, full-frame, and hood-sized segments that are not a road user."""
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    if bw < 8 or bh < 8:
        return False
    area = bw * bh / (width * height)
    cy = (y1 + y2) / 2 / height
    if area > 0.45 or cy < 0.22:
        return False
    if label == "person" and (bw > bh * 1.35 or area > 0.2):
        return False
    if label in ("car", "truck", "bus") and area > 0.4 and bw > bh * 2.6 and cy > 0.8:
        return False
    return True


def _clip_box(bbox: dict, width: int, height: int) -> tuple[int, int, int, int] | None:
    """Map SAM boxes into display space. Discard empty clips after edge overlap."""
    if width <= 0 or height <= 0:
        return None
    x1 = max(0, min(width, int(round(bbox["xmin"]))))
    y1 = max(0, min(height, int(round(bbox["ymin"]))))
    x2 = max(0, min(width, int(round(bbox["xmax"]))))
    y2 = max(0, min(height, int(round(bbox["ymax"]))))
    if x1 >= x2 or y1 >= y2:
        return None
    return x1, y1, x2, y2


def _service():
    import sam3_service

    return sam3_service


def ready() -> bool:
    try:
        from transformers import Sam3Model  # noqa: F401
    except ImportError:
        return False
    import os

    if os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN"):
        return True
    cache = Path.home() / ".cache" / "huggingface" / "hub" / "models--facebook--sam3"
    return cache.is_dir()


class Sam3Dashcam:
    version = f"Meta SAM 3 dashcam {_SAM3_SHA}"
    capabilities = tuple(LABELS.values())

    def __init__(self, threshold: float = 0.35):
        import os

        os.environ.setdefault("SAM3_DEVICE", "auto")
        self.threshold = threshold
        self.preprocess_s = 0.0
        self.graph_s = 0.0
        svc = _service()
        if not svc.load_sam3():
            raise ValueError("SAM 3 could not load — set HF_TOKEN and pip install transformers")

    def infer(self, image: np.ndarray) -> list[Detection]:
        started = perf_counter()
        ok, buf = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
        if not ok:
            return []
        encoded = perf_counter()
        self.preprocess_s += encoded - started
        import os

        os.environ["SAM3_DASHCAM_CONF"] = f"{self.threshold:.3f}"
        os.environ.setdefault("SAM3_DASHCAM_MAX_DIM", "640")
        result = _service().run_detection(buf.tobytes(), mode="dashcam")
        self.graph_s += perf_counter() - encoded
        height, width = image.shape[:2]
        out: list[Detection] = []
        for d in result.get("detections", []):
            conf = min(1.0, max(0.0, float(d["confidence"])))
            if conf < self.threshold:
                continue
            label = d["label"]
            if label not in _ALLOWED:
                continue
            # Weak "person" hits on this model are usually trees or signposts.
            if label == "person" and conf < max(self.threshold, 0.45):
                continue
            box = _clip_box(d["bbox"], width, height)
            if box is None or not _plausible_road_box(label, box, width, height):
                continue
            out.append(Detection(label=label, confidence=conf, box=box))
        _release_inference_memory()
        return out

    def close(self) -> None:
        return