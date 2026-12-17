"""
Model registry — maps a model name to its implementation.

What this file does:
  Keeps a table of known model ids (`sam3`, `yolo`, `yolo_world`) and factories
  that construct them. Exposes helpers to list models, get one by name, and
  always fetch SAM 3 for entrance detection.

Why it exists:
  Adding a model becomes a one-line registry entry so `/api/scan`, CLI flags,
  and the frontend picker stay in sync automatically.

Where it fits:
  Imported via `models.get_model` / `available_models` throughout the pipeline.

In plain English:
  A phone book of available AI engines — look up "sam3" and get a ready-to-use
  detector object.
"""
from __future__ import annotations

from typing import Callable
import os
import config

from .base import SegmentationModel, Tile
from .cvscan_remote import RemoteCVScanModel

#: Entrance detection only ever runs on SAM 3 — no other model here can do it.
#: Selecting a different *footprint* model must not change this.
ENTRANCE_MODEL = "sam3"

#: name -> zero-arg factory. Constructed lazily so heavy models never load on import.
_FACTORIES: dict[str, Callable[[], SegmentationModel]] = {
    "sam3": lambda: RemoteCVScanModel("sam3", supports_entrances=True),
    # Same CV Scan /detect contract. engine=sam3.1 runs facebook/sam3.1 on one tile.
    "sam3.1": lambda: RemoteCVScanModel("sam3.1", supports_entrances=True),
    "yolo": lambda: RemoteCVScanModel("yolo"),
    "yolo_world": lambda: RemoteCVScanModel("yolo_world"),
}

_sam_poly_url = os.getenv("SAMPOLYBUILD_API_URL", "").strip().rstrip("/")
if os.getenv("ENABLE_SAMPOLYBUILD") == "1" and _sam_poly_url:
    _FACTORIES["sampolybuild"] = lambda: RemoteCVScanModel("sampolybuild", url=_sam_poly_url)


def model_version(name: str) -> str | None:
    if name == "sam3":
        return config.SAM3_MODEL_VERSION or None
    if name == "sampolybuild":
        return config.SAMPOLYBUILD_MODEL_VERSION or None
    return None


def available_models() -> list[str]:
    """
    Return the list of registered model ids.

    Why: Powers CLI `--model` choices and the API `/api/models` endpoint so the
    UI never hard-codes names that could drift from the backend. Scan choices
    are SAM 3 and SAM 3.1. YOLO stays registered for callers that pass it directly.
    """
    return [name for name in _FACTORIES if name in {"sam3", "sam3.1", "sampolybuild"}]


def get_model(name: str) -> SegmentationModel:
    """
    Resolve a model name to a fresh detector instance.

    Inputs: Case-insensitive name such as "sam3".
    Returns: A SegmentationModel ready for `.scan()` / `.detect()`.
    Raises: ValueError if the name is unknown.
    """
    key = name.strip().lower()
    try:
        return _FACTORIES[key]()
    except KeyError:
        raise ValueError(
            f"unknown model {name!r} — expected one of {available_models()}"
        ) from None


def entrance_model() -> SegmentationModel:
    """
    Always return SAM 3 for entrance detection.

    Why: Other footprint models cannot locate doorways. Encoding that rule here
    prevents callers from accidentally using the wrong engine later.
    """
    model = get_model(ENTRANCE_MODEL)
    assert model.supports_entrances, "ENTRANCE_MODEL must support entrances"
    return model


__all__ = [
    "ENTRANCE_MODEL",
    "SegmentationModel",
    "Tile",
    "available_models",
    "entrance_model",
    "get_model",
]
