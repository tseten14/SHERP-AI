"""Fast inference hook for building segmentation masks."""

from __future__ import annotations

import logging
from pathlib import Path

import albumentations as A
import cv2
import numpy as np
import torch
from albumentations.pytorch import ToTensorV2

from segmentation.config import SegmentationConfig
from segmentation.model import create_model

logger = logging.getLogger(__name__)

_loaded_models: dict[str, tuple[torch.nn.Module, str]] = {}


def _build_inference_transform(image_size: int) -> A.Compose:
    return A.Compose(
        [
            A.Resize(image_size, image_size),
            A.Normalize(mean=(0.485, 0.456, 0.406), std=(0.229, 0.224, 0.225)),
            ToTensorV2(),
        ]
    )


def _resolve_device() -> str:
    raw = (__import__("os").environ.get("SMP_DEVICE") or "auto").strip().lower()
    if raw == "cpu":
        return "cpu"
    if raw == "cuda" and torch.cuda.is_available():
        return "cuda"
    if raw == "mps" and hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    if raw == "auto":
        if torch.cuda.is_available():
            return "cuda"
        if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return "mps"
    return "cpu"


def load_model(model_path: str | Path, config: SegmentationConfig | None = None) -> torch.nn.Module:
    """Load a trained U-Net checkpoint onto the configured device."""
    cfg = config or SegmentationConfig.from_env()
    path = Path(model_path)
    if not path.exists():
        raise FileNotFoundError(
            f"Segmentation weights not found at {path}. "
            "Train with scripts/train_building_segmentation.py or set SMP_MODEL_PATH."
        )

    cache_key = str(path.resolve())
    if cache_key in _loaded_models:
        return _loaded_models[cache_key][0]

    device = _resolve_device()
    model = create_model(
        backbone=cfg.backbone,  # type: ignore[arg-type]
        encoder_weights=None,
        in_channels=cfg.in_channels,
        classes=cfg.classes,
    )
    checkpoint = torch.load(path, map_location=device, weights_only=False)
    state_dict = checkpoint.get("model_state_dict", checkpoint)
    model.load_state_dict(state_dict)
    model.to(device)
    model.eval()
    _loaded_models[cache_key] = (model, device)
    logger.info("Loaded segmentation model from %s on %s", path, device)
    return model


def predict_probabilities(
    image_array: np.ndarray, model_path: str | Path, *, config: SegmentationConfig | None = None,
) -> np.ndarray:
    """Return the original-grid sigmoid output used to score and threshold footprints."""
    if image_array.ndim != 3 or image_array.shape[2] != 3:
        raise ValueError("image_array must be HxWx3 RGB")

    cfg = config or SegmentationConfig.from_env()
    model = load_model(model_path, cfg)
    _, device = _loaded_models[str(Path(model_path).resolve())]

    orig_h, orig_w = image_array.shape[:2]
    transform = _build_inference_transform(cfg.image_size)
    tensor = transform(image=image_array)["image"].unsqueeze(0).to(device)

    with torch.inference_mode():
        logits = model(tensor)
        probs = torch.sigmoid(logits)[0, 0].cpu().numpy()

    return cv2.resize(probs, (orig_w, orig_h), interpolation=cv2.INTER_NEAREST)


def predict_mask(
    image_array: np.ndarray, model_path: str | Path, *,
    config: SegmentationConfig | None = None, threshold: float | None = None,
) -> np.ndarray:
    cfg = config or SegmentationConfig.from_env()
    scores = predict_probabilities(image_array, model_path, config=cfg)
    return (scores >= (cfg.threshold if threshold is None else threshold)).astype(np.uint8) * 255
