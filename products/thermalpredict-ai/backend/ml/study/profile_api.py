"""Run once per model in a fresh process to isolate memory high-water marks."""

import argparse
import base64
import io
import json
import os
import resource
import sys
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

import inference


def profile(root, kind, device):
    image = Image.fromarray(np.load(root / "runs/test-0.npz")["rgb"])
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    encoded = base64.b64encode(buf.getvalue()).decode()
    source = (
        root / "runs/segfly.spatial.pt"
        if kind == "spatial"
        else inference.BACKEND_ROOT / "ml/checkpoints/fold_0_best_ft.pt"
    )
    os.environ.update(
        THERMALGEN_DEVICE=device,
        THERMALGEN_CHECKPOINT=str(source),
        THERMALGEN_PT_ENSEMBLE="0",
        THERMALGEN_PT_TTA="0",
    )
    times = []
    for _ in range(24):
        start = time.perf_counter()
        output = inference.predict_rgb_to_thermal(encoded)
        if device == "mps":
            torch.mps.synchronize()
        times.append((time.perf_counter() - start) * 1000)
    if output["raster"]["model"] != source.name:
        raise ValueError("Unexpected checkpoint")
    result = {
        "model": kind,
        "device": device,
        "cold_ms": times[0],
        "p50_ms": float(np.median(times[4:])),
        "p95_ms": float(np.percentile(times[4:], 95)),
        "peak_rss_mib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        / (1024**2 if sys.platform == "darwin" else 1024),
    }
    if device == "mps":
        result["metal_driver_end_mib"] = torch.mps.driver_allocated_memory() / 1024**2
    print(result)
    (root / f"runs/{kind}-{device}.json").write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("kind", choices=["original", "spatial"])
    parser.add_argument("--device", default="mps", choices=["mps", "cpu"])
    args = parser.parse_args()
    profile(args.root, args.kind, args.device)
