#!/usr/bin/env python3
"""Generate train_test_split.json and Weather_data_and_code/drone_and_weather_metadata.json
for thermalgen_end_to_end.ipynb from paired RGB / Thermal folders.

Run from repository root:
  python backend/ml/scripts/prepare_end_to_end_data.py

Looks for (first match wins):
  backend/Dataset/RGB + Thermal  (primary)
  backend/ml/data/Train_2 2/Data/RGB + Thermal (symlink fallback)
  Train_2 2/RGB + Thermal at repo root
  ML/data/Train_2 2/Data/RGB + Thermal (legacy)
"""
from __future__ import annotations

import json
from pathlib import Path


def _paired_dirs(root: Path) -> tuple[Path, Path]:
    candidates = [
        (
            root / "backend" / "Dataset" / "RGB",
            root / "backend" / "Dataset" / "Thermal",
        ),
        (
            root / "backend" / "ml" / "data" / "Train_2 2" / "Data" / "RGB",
            root / "backend" / "ml" / "data" / "Train_2 2" / "Data" / "Thermal",
        ),
        (root / "Train_2 2" / "RGB", root / "Train_2 2" / "Thermal"),
        (
            root / "ML" / "data" / "Train_2 2" / "Data" / "RGB",
            root / "ML" / "data" / "Train_2 2" / "Data" / "Thermal",
        ),
    ]
    for rgb_dir, th_dir in candidates:
        if rgb_dir.is_dir() and th_dir.is_dir():
            return rgb_dir, th_dir
    hint = root / "backend" / "Dataset"
    raise SystemExit(
        "No paired RGB/Thermal folders found. Expected e.g.\n"
        f"  {hint}/RGB and .../Thermal, or\n"
        f"  {root / 'backend' / 'ml' / 'data' / 'Train_2 2' / 'Data'}/RGB and .../Thermal."
    )


def _find_repo_root() -> Path:
    d = Path(__file__).resolve().parent
    for _ in range(6):
        if (d / ".git").is_dir() or (d / "train_test_split.json").is_file():
            return d
        d = d.parent
    return Path(__file__).resolve().parent.parent.parent.parent


def main() -> None:
    root = _find_repo_root()
    rgb_dir, th_dir = _paired_dirs(root)
    print("Using RGB:", rgb_dir)
    print("Using Thermal:", th_dir)

    names = sorted(
        p.name
        for p in rgb_dir.glob("*")
        if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".tif", ".tiff"}
    )
    paired = [n for n in names if (th_dir / n).is_file()]
    if not paired:
        raise SystemExit("No paired RGB/thermal filenames.")

    raw_map = {n: [n, n] for n in paired}
    (root / "train_test_split.json").write_text(json.dumps(raw_map, indent=2))
    print("Wrote train_test_split.json with", len(paired), "pairs")

    meta: dict[str, dict] = {}
    for i, n in enumerate(paired):
        meta[n] = {
            "timestamp": "2024-08-15 12:00:00",
            "lat": 42.28 + (i % 50) * 0.001,
            "lng": -83.74 + (i % 40) * 0.001,
            "temperature_2m": 28.0 + (i % 10) * 0.1,
            "relative_humidity_2m": 60.0,
            "total_cloud_cover": 20.0,
            "wind_speed_10m": 5.0,
            "wind_direction_10m": 180.0,
            "direct_radiation": 800.0,
            "diffuse_radiation": 100.0,
            "weather_code": 0.0,
        }
    wd = root / "Weather_data_and_code"
    wd.mkdir(parents=True, exist_ok=True)
    out = wd / "drone_and_weather_metadata.json"
    out.write_text(json.dumps(meta, indent=2))
    print("Wrote", out)


if __name__ == "__main__":
    main()
