"""Index legally supplied street photographs. No source is treated as overlapping
unless the measured camera positions are within 25 metres.

Mapillary requires an access token and was not queried.
KartaView images are CC BY-SA 4.0, but the 2016–2018 Ann Arbor files did not
download from the public storage hosts.
Wikimedia Commons photographs are usable under their stated licence. The two
Main Street frames are 152 metres apart, so they are separate views.
A local directory is the supported import path:

    python3 data-pipeline/street-imagery.py ./street-photos ./image-index
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import importlib.util

import numpy as np
from PIL import Image

_spec = importlib.util.spec_from_file_location(
    "depth_anything3", Path(__file__).with_name("depth-anything3.py")
)
_module = importlib.util.module_from_spec(_spec)
assert _spec and _spec.loader
_spec.loader.exec_module(_module)
separation_meters = _module.separation_meters
views_can_overlap = _module.views_can_overlap

MAX_OVERLAP_METRES = 25
LICENSES = {
    "mapillary": "CC BY-SA. Requires a Mapillary access token. Not queried.",
    "kartaview": "CC BY-SA 4.0. Storage files for the downtown sequences did not download.",
    "wikimedia": "Use the licence recorded on each file. The Main Street pair is CC BY-SA 4.0.",
    "local": "Supplied by the operator. The pipeline does not assign a licence.",
}


def sharpness(image: Image.Image) -> float:
    """Variance of a simple gradient. Higher means more edge detail."""
    small = np.asarray(image.convert("L").resize((64, 64)), np.float32)
    gradient = np.abs(np.diff(small, axis=0)).mean() + np.abs(np.diff(small, axis=1)).mean()
    return float(gradient)


def describe_image(path: Path) -> dict:
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    with Image.open(path) as image:
        width, height = image.size
        score = sharpness(image)
        gps = image.getexif().get_ifd(0x8825)
    return {
        "file": path.name,
        "sha256": digest,
        "width": width,
        "height": height,
        "sharpness": round(score, 3),
        "gps": bool(gps),
    }


def index_directory(source: Path) -> dict:
    frames = [
        describe_image(path)
        for path in sorted(source.iterdir())
        if path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
    ]
    seen: set[str] = set()
    unique = []
    duplicates = []
    for frame in frames:
        if frame["sha256"] in seen:
            duplicates.append(frame["file"])
        else:
            seen.add(frame["sha256"])
            unique.append(frame)
    return {
        "source": "local",
        "licence": LICENSES["local"],
        "frames": unique,
        "duplicates": duplicates,
        "overlap": False,
        "reason": "Local files have no verified camera positions until a GPS sidecar is supplied.",
    }


def geographic_set(locations: list[tuple[float, float]]) -> dict:
    distances = [
        round(separation_meters(left, right), 1)
        for left, right in zip(locations, locations[1:])
    ]
    accepted = views_can_overlap(locations, MAX_OVERLAP_METRES)
    return {
        "separationsMetres": distances,
        "maximumForOverlap": MAX_OVERLAP_METRES,
        "acceptedAsOverlapping": accepted,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = index_directory(args.source)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"frames": len(report["frames"]), "duplicates": report["duplicates"]}))


if __name__ == "__main__":
    main()
