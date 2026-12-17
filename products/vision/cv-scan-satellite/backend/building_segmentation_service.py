"""FastAPI service wrapper for SMP building segmentation (satellite mode)."""

from __future__ import annotations

from pipeline import run_building_pipeline


def run_smp_building_detection(image_bytes: bytes, mode: str = "satellite") -> dict:
    """Run the U-Net building pipeline on satellite imagery."""
    if mode != "satellite":
        raise ValueError("SMP U-Net supports satellite buildings only. Choose SAM 3 or YOLO for Street View.")
    return run_building_pipeline(image_bytes)["detection_result"]
