"""
Pluggable building-footprint segmentation models.

What this package does:
  Packages the shared interface and registry so the rest of the app can say
  "run model X on this image" without caring how that model is hosted.

Why it exists:
  New detectors should plug in with one registry line instead of rewriting the
  scan API and CLI every time.

Where it fits:
  Used by `review_api.py` (`/api/scan`) and `detect.py`. Concrete engines for
  SAM 3 / YOLO live in `cvscan_remote.py` and talk to CV-Scan-Satellite :8000.

What it interacts with:
  - `base.py` (Tile + SegmentationModel)
  - `registry.py` (name → factory)
  - `cvscan_remote.py` (HTTP client to CV-Scan)

In plain English:
  This is the "adapters" drawer — a standard way to plug different AI building
  finders into the same sockets the website and batch scripts already use.

Example:
    from models import get_model, Tile
    fc = get_model("sam3").scan(Tile(image=jpeg_bytes, bbox=(w, s, e, n)))
"""
from __future__ import annotations

from .base import SegmentationModel, Tile
from .registry import (
    ENTRANCE_MODEL,
    available_models,
    entrance_model,
    get_model,
    model_version,
)

__all__ = [
    "ENTRANCE_MODEL",
    "SegmentationModel",
    "Tile",
    "available_models",
    "entrance_model",
    "get_model",
]
