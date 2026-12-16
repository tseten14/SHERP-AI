"""Extend the five pilot review stations for a private city build before native QA."""

import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worldbuild"))
from geography import DATA  # noqa: E402

# All positions are eye height over the prepared game roads. Yaw is in
# radians, west positive. The reference five stay first for before/after QA.
STATIONS = [
    ("Main and Liberty north", [-456.75, 18.10, -188.45], 0.068, 0.145),
    ("Cherry Republic", [-455.89, 18.10, -190.27], -1.06, 0.132),
    ("First National", [-455.14, 17.85, -293.28], -2.238, 0.383),
    ("Michigan Theater", [94.093, 27.91, -148.052], -0.805, 0.172),
    ("State Theatre", [183.41, 28.57, -134.744], -0.526, 0.201),
    ("Collingwood Drive", [-2932.0, 48.79, -45.0], -0.91, 0.112),
    ("Barton Drive", [-121.0, 0.99, -2878.0], 0.705, 0.08),
]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot", type=Path, required=True)
    pilot = parser.parse_args().pilot.resolve()
    if DATA.resolve() == pilot or not (DATA / "city-build/cells.json").is_file():
        parser.error("Use a separate prepared city profile")
    original = json.loads((pilot / "street-review.json").read_text())
    extra = [
        dict(name=name, position=pos, yaw=yaw, pitch=pitch)
        for name, pos, yaw, pitch in STATIONS
    ]
    (DATA / "street-review.json").write_text(json.dumps(original + extra, indent=2))
