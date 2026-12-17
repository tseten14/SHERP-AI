"""Two directions of joint held-site and held-date transfer during development."""

import argparse
import json
from pathlib import Path

from .prepare import CACHE, unique
from .train import TRIALS, fit


def cross_validate(root, device):
    # Frozen development subset, intentionally independent of final test images.
    rows = []
    for i in [*range(58, 86, 2), *range(168, 182)]:
        rows += json.loads((root / CACHE / f"{i}.json").read_text())["rows"]
    rows = list(unique(rows, []))
    out = root / "cv"
    out.mkdir(exist_ok=True)
    scores = {}
    for site in ["scene_03", "scene_05"]:
        train = [r for r in rows if r["scene"] != site]
        val = [r for r in rows if r["scene"] == site][::8]
        scores[site] = {
            t: fit(root, train, val, device, t, out / f"{site}-{t}.pt", epochs=5)
            for t in TRIALS
        }
        (out / "scores.json").write_text(json.dumps(scores, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--device", default="mps")
    args = parser.parse_args()
    cross_validate(args.root, args.device)
