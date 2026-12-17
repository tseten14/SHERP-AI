"""Associate an existing SAM 3 segmentation with a cached Depth Anything 3 depth map.

Run with the A2 model environment, which already has the local facebook/sam3
snapshot. This does not load Depth Anything 3 and does not download weights.

    products/vision/a2-footprints/.venv-model/bin/python data-pipeline/sam3-depth.py \
      data-pipeline/da3-cache/sources/main-liberty/main-25.jpg \
      data-pipeline/da3-cache/188ddd6c1aceda13/000-main-25/depth.npz \
      data-pipeline/da3-cache/188ddd6c1aceda13/000-main-25
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SERVICE = ROOT / "products/vision/a2-footprints/backend/model_service"
ENV_FILE = ROOT / "products/vision/a2-footprints/.env"

COLORS = {
    "road": (90, 90, 94),
    "sidewalk": (176, 168, 150),
    "building": (140, 92, 70),
    "tree": (62, 122, 74),
    "car": (176, 64, 54),
    "person": (214, 146, 62),
    "traffic light": (214, 196, 72),
}


def load_model_dir() -> None:
    if os.environ.get("SAM3_MODEL_DIR"):
        return
    for line in ENV_FILE.read_text().splitlines():
        if line.startswith("SAM3_MODEL_DIR="):
            os.environ["SAM3_MODEL_DIR"] = line.split("=", 1)[1].strip().strip('"').strip("'")
            return
    raise SystemExit("SAM3_MODEL_DIR is not configured.")


def exclude_dynamic(confidence: np.ndarray, dynamic: np.ndarray) -> np.ndarray:
    """Zero depth confidence where a dynamic mask is set."""
    confidence = np.asarray(confidence, np.float32).copy()
    mask = np.asarray(dynamic)
    if mask.shape != confidence.shape:
        mask = np.asarray(
            Image.fromarray((mask > 0).astype(np.uint8) * 255).resize(
                (confidence.shape[1], confidence.shape[0]), Image.Resampling.NEAREST
            )
        )
    confidence[mask > 0] = 0
    return confidence


def main() -> None:
    photo = Path(sys.argv[1])
    depth_path = Path(sys.argv[2])
    output = Path(sys.argv[3])
    load_model_dir()
    os.environ.setdefault("SAM3_DEVICE", "mps")
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
    sys.path.insert(0, str(SERVICE))
    import sam3_service

    image = Image.open(photo).convert("RGB")
    result = sam3_service.segment_street_classes(image)
    depth_file = np.load(depth_path)
    depth = np.asarray(depth_file["depth"], np.float32)
    confidence = np.asarray(depth_file["confidence"], np.float32)
    dynamic = np.zeros(next(iter(result["masks"].values())).shape, np.uint8)
    for label in result["dynamic"]:
        dynamic = np.maximum(dynamic, result["masks"].get(label, dynamic))
    filtered = exclude_dynamic(confidence, dynamic)
    removed = int(((confidence > 0) & (filtered == 0)).sum())
    overlay = np.zeros((*dynamic.shape, 3), np.uint8)
    for label, color in COLORS.items():
        mask = result["masks"].get(label)
        if mask is not None:
            overlay[mask > 0] = color
    output.mkdir(parents=True, exist_ok=True)
    Image.fromarray(overlay).save(output / "semantic.png")
    np.savez_compressed(
        output / "semantic.npz",
        filtered_confidence=filtered,
        **{label.replace(" ", "_"): mask for label, mask in result["masks"].items()},
    )
    summary = {
        "model": result["model"],
        "device": result["device"],
        "seconds": round(result["seconds"], 2),
        "inferenceSize": [result["width"], result["height"]],
        "scores": result["scores"],
        "pixels": {label: int((mask > 0).sum()) for label, mask in result["masks"].items()},
        "dynamicPixelsRemovedFromDepth": removed,
        "depthShape": list(depth.shape),
        "downloadedWeights": False,
    }
    (output / "semantic.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps({k: summary[k] for k in ("device", "seconds", "pixels", "scores", "dynamicPixelsRemovedFromDepth")}))


if __name__ == "__main__":
    main()
