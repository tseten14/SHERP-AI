"""Run one SAM 3 analysis job locally. Exits 0 when the worker completes."""

from __future__ import annotations

import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from media import inspect  # noqa: E402
from worker import peak_mb, run  # noqa: E402


def main() -> int:
    sample = ROOT / "ui/samples/annapolis-traffic-queue.mp4"
    if len(sys.argv) > 1:
        sample = Path(sys.argv[1])
    if not sample.is_file():
        print("missing sample", sample, file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="geovideo-sam3-") as tmp:
        root = Path(tmp)
        shutil.copy(sample, root / "source")
        meta = inspect(root / "source")
        request = {
            "video_id": sample.stem,
            "job_id": "sam3-smoke",
            "options": {
                "provider": "sam3",
                "mode": "balanced",
                "confidence": 0.35,
                "objects": True,
                "lanes": True,
                "surface": True,
                "faces": True,
                "vehicles": True,
                "plates": False,
                "location": False,
                "export_labels": True,
                "export_boxes": True,
                "export_lanes": True,
                "export_surface": True,
                "export_trails": False,
                "retention": 1,
            },
            "metadata": meta,
        }
        (root / "request.json").write_text(json.dumps(request))

        err: str | None = None

        def notify(**values):
            if values.get("error"):
                nonlocal err
                err = values["error"]
            elif values.get("stage") == "Complete":
                print(
                    "complete",
                    "frames",
                    values.get("frames"),
                    "peak_mb",
                    values.get("peak_mb"),
                )

        run(root, request, notify)
        if err:
            print("failed:", err, "peak_mb", peak_mb(), file=sys.stderr)
            return 1
        print("peak_mb", peak_mb())
        return 0


if __name__ == "__main__":
    raise SystemExit(main())