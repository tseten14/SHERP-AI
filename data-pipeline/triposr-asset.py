"""Offline image-to-3D export with stabilityai/TripoSR.

Run with the isolated environment, not during the simulation:

    data-pipeline/.venv-triposr/bin/python data-pipeline/triposr-asset.py object.png data-pipeline/triposr-cache/object

The output is a generated mesh. It is not a surveyed geographic object.
The Hugging Face token is read by the existing local login file. This script
does not print it.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")


def main() -> None:
    image = Path(sys.argv[1])
    output = Path(sys.argv[2])
    output.mkdir(parents=True, exist_ok=True)
    from abstract3d import Scene3DManager

    Scene3DManager(backend_id="triposr").i23d(
        str(image),
        output_dir=str(output),
        format="glb",
        device="mps",
    )
    meta_path = output / "metadata.json"
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
    meta["geographic_verified"] = False
    meta["live_simulation"] = False
    meta_path.write_text(json.dumps(meta, indent=2) + "\n")
    print(
        json.dumps(
            {
                "device": meta.get("device"),
                "seconds": (meta.get("timings_s") or {}).get("total"),
                "inference_s": (meta.get("timings_s") or {}).get("inference"),
                "faces": meta.get("face_count"),
                "vertices": meta.get("vertex_count"),
                "mps_allocated_bytes": (meta.get("memory") or {}).get(
                    "mps_allocated_bytes"
                ),
            }
        )
    )


if __name__ == "__main__":
    main()
