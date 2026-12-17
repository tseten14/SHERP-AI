"""Separate, exploratory transfer to private Ann Arbor IronRed previews."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import torch

from spatial import load_spatial

from .baselines import fit_heads, legacy
from .evaluate import evaluate
from .prepare import CACHE, original, pack, unique
from .train import calibrate, fit, shard


def cache_local(root, local):
    dest = root / CACHE
    dest.mkdir(parents=True, exist_ok=True)
    rows = []
    files = sorted(
        p for p in (local / "RGB").glob("*.JPG") if not 57 <= int(p.stem) <= 86
    )
    for i in range(0, len(files), 32):
        group = files[i : i + 32]
        data = np.lib.format.open_memmap(
            dest / f"{i}.npy", mode="w+", shape=(len(group), 512, 640, 5), dtype="uint8"
        )
        for j, p in enumerate(group):
            data[j], meta = pack(original(p))
            rows.append(dict(shard=i, index=j, name=p.name, altitude="unknown", **meta))
        del data
    rejects = []
    accepted = list(unique(rows, rejects))
    (dest / "manifest.json").write_text(
        json.dumps({"rows": accepted, "rejected": rejects})
    )
    return accepted


def partition(row):
    # Approximate westing from the eastern end of the flight corridor.
    west = (-row["lon"] - 83.7435) * 82000
    if west >= 250:
        return "train"
    if 155 <= west < 205:
        return "validation"
    if 95 <= west < 140:
        return "calibration"
    if west <= 60:
        return "test"
    return "buffer"


def run(study, local, device):
    root = study / "ironred"
    rows = cache_local(root, local)
    train, val, cal, test = (
        [r for r in rows if partition(r) == part]
        for part in ("train", "validation", "calibration", "test")
    )
    counts = list(map(len, (train, val, cal, test)))
    if not all(counts):
        raise ValueError("Incomplete corridor split")
    print("Corridor counts", counts, flush=True)
    out = root / "runs"
    out.mkdir(exist_ok=True)
    source = study / "runs/segfly.spatial.pt"
    trial = torch.load(source, map_location="cpu", weights_only=True)["trial"]
    scores = {}
    for mode, init in [("scratch", None), ("transfer", source)]:
        scores[mode] = fit(
            root,
            train,
            val,
            device,
            trial,
            out / f"{mode}.pt",
            epochs=24,
            patience=5,
            initialize=init,
        )
    choice = min(scores, key=lambda k: min(scores[k]))
    checkpoint = torch.load(out / f"{choice}.pt", map_location="cpu", weights_only=True)
    calibrate(root, train, cal, device, checkpoint)
    checkpoint["manifest"] = hashlib.sha256(
        (root / CACHE / "manifest.json").read_bytes()
    ).hexdigest()
    checkpoint["palette"] = "IronRed"
    path = out / "ironred.spatial.pt"
    torch.save(checkpoint, path)
    (out / "training.json").write_text(
        json.dumps(
            {
                "counts": counts,
                "choice": choice,
                "scores": scores,
                "scale": checkpoint["scale"],
                "manifest": checkpoint["manifest"],
            },
            indent=2,
        )
    )
    model = load_spatial(path, device)
    base = legacy(device)
    heads = fit_heads(base, root, train)
    evaluate(root, test, "corridor", base, heads, model)
    shard.cache_clear()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("local", type=Path)
    parser.add_argument("--device", default="mps")
    args = parser.parse_args()
    run(args.root, args.local, args.device)
