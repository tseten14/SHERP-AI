"""Meta SAM 3 dashcam detector via the shared cv-scan SAM service."""

from __future__ import annotations

import sys
from hashlib import sha256
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np
from PIL import Image

from models import Detection, LABELS

_BACKEND = Path(__file__).resolve().parents[2] / "cv-scan-satellite" / "backend"
if _BACKEND.is_dir() and str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

_SAM3_SHA = sha256(b"facebook/sam3-dashcam").hexdigest()[:12]
_ALLOWED = set(LABELS.values())


def _plausible_road_box(
    label: str,
    box: tuple[int, int, int, int],
    width: int,
    height: int,
    confidence: float = 1.0,
) -> bool:
    """Drop sky, full-frame, and hood-sized segments that are not a road user."""
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    if bw < 4 or bh < 4:
        return False
    area = bw * bh / (width * height)
    cy = (y1 + y2) / 2 / height
    if label == "stop sign":
        # Chevron boards score like a stop sign, but well under the real sign.
        return (
            confidence >= 0.70
            and area <= 0.03
            and 0.30 < cy < 0.55
            and 0.75 <= (bh / max(bw, 1)) <= 1.35
            and bh < 0.22 * height
        )
    if label == "traffic light":
        return area <= 0.03 and 0.04 < cy < 0.62 and bh >= bw * 0.45 and bh < 0.22 * height
    vehicles = ("car", "truck", "bus", "bicycle", "motorcycle")
    # A close vehicle can cover most of the frame. Only a near full-frame blob is rejected.
    if area > (0.85 if label in vehicles else 0.45):
        return False
    if label in vehicles:
        # Dashboard, hood, and lane-line strips are wide and short. A real vehicle is not.
        if bw >= 0.40 * width and bh <= 0.08 * height:
            return False
        if y2 >= 0.86 * height and bw >= 0.55 * width and bh <= 0.34 * height and bw >= 2.0 * bh:
            return False
        # Only tiny boxes above the traffic band. Distant cars near the horizon stay.
        if cy < 0.33 and area < 0.0035:
            return False
        # Weak tiny boxes in the upper band are rails and fragments. Horizon traffic is lower,
        # and portrait clips put that horizon higher in the frame.
        horizon = 0.40 if height > width else 0.44
        if confidence < 0.75 and area < 0.002 and cy < horizon:
            return False
        # A low score on a tiny box is a fragment, even when it sits in the traffic band.
        if confidence < 0.55 and area < 0.003:
            return False
        if confidence < 0.60 and area < 0.001:
            return False
        # A 0.57-score speck beside a distant car in fog is a light, not a second vehicle.
        # The Maryland far car scores higher than this and stays.
        if confidence < 0.58 and area < 0.0016:
            return False
        # A short wide sliver across parked cars is a gap or a reflection, not one vehicle.
        if bh <= 0.06 * height and bw >= bh * 1.8 and area < 0.02:
            return False
        if cy < 0.12:
            return False
        if bw < 0.012 * width and bh > bw * 3:
            return False
    elif cy < 0.22:
        return False
    if label == "person" and (bw > bh * 1.35 or area > 0.2 or area < 0.0035 or bh < 0.06 * height):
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
        # The image tower is the slow part. Leave the CPU threads available for it.
        os.environ.setdefault("SAM3_SYSTEM_FRIENDLY", "0")
        self.threshold = threshold
        self.preprocess_s = 0.0
        self.graph_s = 0.0
        svc = _service()
        if not svc.load_sam3():
            raise ValueError("SAM 3 could not load — set HF_TOKEN and pip install transformers")

    def infer(self, image: np.ndarray) -> list[Detection]:
        started = perf_counter()
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        pil = Image.fromarray(rgb)
        encoded = perf_counter()
        self.preprocess_s += encoded - started
        import os

        os.environ["SAM3_DASHCAM_CONF"] = f"{self.threshold:.3f}"
        result = _service().run_detection_image(pil, mode="dashcam")
        self.graph_s += perf_counter() - encoded
        return self._pack(image, result)

    def infer_many(self, images: list[np.ndarray]) -> list[list[Detection]]:
        """Run several frames through one vision encode."""
        if not images:
            return []
        if len(images) == 1:
            return [self.infer(images[0])]
        started = perf_counter()
        pil_images = [
            Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB)) for image in images
        ]
        self.preprocess_s += perf_counter() - started
        import os

        os.environ["SAM3_DASHCAM_CONF"] = f"{self.threshold:.3f}"
        encoded = perf_counter()
        grouped = _service()._detect_dashcam_many(pil_images, self.threshold)
        self.graph_s += perf_counter() - encoded
        packed = []
        for image, dets in zip(images, grouped):
            packed.append(self._pack(image, {"detections": dets}))
        return packed

    def _pack(self, image: np.ndarray, result: dict) -> list[Detection]:
        height, width = image.shape[:2]
        out: list[Detection] = []
        for d in result.get("detections", []):
            conf = min(1.0, max(0.0, float(d["confidence"])))
            if conf < self.threshold:
                continue
            label = d["label"]
            if label not in _ALLOWED:
                continue
            # Weak person scores on this model are shrines, poles, and signposts.
            if label == "person" and conf < max(self.threshold, 0.50):
                continue
            box = _clip_box(d["bbox"], width, height)
            if box is None or not _plausible_road_box(label, box, width, height, conf):
                continue
            outline = []
            for pt in d.get("polygon") or []:
                if len(pt) < 2:
                    continue
                outline.append(
                    (max(0, min(width - 1, int(round(pt[0])))), max(0, min(height - 1, int(round(pt[1])))))
                )
            if len(outline) > 72:
                outline = outline[:72]
            if len(outline) < 3:
                outline = []
            out.append(Detection(label=label, confidence=conf, box=box, outline=outline))
        return out

    def close(self) -> None:
        return