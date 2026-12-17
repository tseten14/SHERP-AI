"""Run one product at a time in its own environment."""

import base64
import json
import os
import sys
import time
from pathlib import Path
from io import BytesIO

out = Path(os.environ["CACHE"])
root = Path(os.environ["ROOT"])
source = Path(os.environ.get("SOURCE", root))
mode = sys.argv[1]
t = time.perf_counter()
if mode == "bridges":
    sys.path[:0] = [
        str(root / p)
        for p in [
            "products/mapping/geodata-engine/scripts",
            "products/mapping/geodata-engine/backend",
            "packages/mapping-contracts/python",
        ]
    ]
    import sample_ingestion
    from geodata_engine.ingestion import process, IngestionRequest

    result = process(IngestionRequest.model_validate(sample_ingestion.bridges()))
    print(result.report()["error_count"], len(result.features))
    (out / "bridges.json").write_text(
        json.dumps(
            dict(
                report=result.report(),
                coordinates=[r.geometry.coordinates for r in result.features],
            )
        )
    )
elif mode in ("cv", "heat"):
    from PIL import Image

    tile = Image.open(root / "apps/web/public/realworld/capture/naip-2024.webp").crop(
        (1100, 1300, 2124, 2324)
    )
    buf = BytesIO()
    tile.save(buf, "PNG")
    (out / "tile.png").write_bytes(buf.getvalue())
    if mode == "cv":
        sys.path.insert(0, str(source / "products/vision/cv-scan-satellite/backend"))
        import sam3_service as sam

        assert sam.load_sam3()
        result = sam.run_detection(buf.getvalue(), "satellite")
        print(len(result["detections"]))
        (out / "cv.json").write_text(json.dumps(result))
    else:
        sys.path.insert(0, str(source / "products/climate/thermalpredict-ai/backend"))
        import inference

        result = inference.predict_rgb_to_thermal(
            base64.b64encode(buf.getvalue()).decode()
        )
        (out / "heat.png").write_bytes(base64.b64decode(result["thermal_image"]))
        print(result["raster"])
elif mode == "depth":
    from depth_anything_3.api import DepthAnything3
    import numpy as np
    import torch

    m = DepthAnything3.from_pretrained("depth-anything/DA3-BASE").to("mps")
    for i in [1104, *(range(1080, 1225, 4)), 1223]:
        f = out / f"frames/d{min(i,1223)}.jpg"
        start = time.perf_counter()
        pred = m.inference([str(f)], process_res=336)
        print(
            i,
            round(time.perf_counter() - start, 3),
            torch.mps.current_allocated_memory(),
            flush=True,
        )
        np.save(out / f"frames/z{i}.npy", pred.depth[0])
print("elapsed", time.perf_counter() - t)
