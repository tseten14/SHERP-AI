"""Refit a linear intensity head on frozen fold features using streamed ridge regression."""

import argparse
import hashlib
import json
import os
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

import inference

from .train import CACHE, read, split


def legacy(device):
    os.environ.update(THERMALGEN_PT_ENSEMBLE="0", THERMALGEN_PT_TTA="0")
    path = inference.BACKEND_ROOT / "ml/checkpoints/fold_0_best_ft.pt"
    model = inference._load_model(str(path), "env_pt", device)
    if model.notebook.members[0].refiner is None:
        raise ValueError("Benchmark requires refiner_fold_0.pt")
    return model


@torch.inference_mode()
def features(model, images):
    boxes = [
        inference._letterbox_rgb_tensor(Image.fromarray(v[:, :, :3])) for v in images
    ]
    _, w, h, x, y, cw, ch = boxes[0]
    batch = torch.stack([b[0] for b in boxes]).to(model.device)
    hidden = []
    handle = model.notebook.members[0].model.head.register_forward_pre_hook(
        lambda _, args: hidden.append(args[0])
    )
    try:
        pred = model.notebook.predict(batch)
    finally:
        handle.remove()
    return (
        inference._uncrop_thermal_to_original(pred, x, y, cw, ch, h, w),
        hidden[0][:, :, y : y + ch, x : x + cw],
    )


def design(x):
    return torch.cat([torch.ones_like(x[:, :1]), x], dim=1)


def solve(stats):
    # Last column is the target. Penalize slopes only.
    ridge = np.eye(len(stats) - 1) * 1e-4 * stats[0, 0]
    ridge[0, 0] = 0
    return np.linalg.solve(stats[:-1, :-1] + ridge, stats[:-1, -1]).astype("float32")


def fit_stats(model, root, rows):
    sums = [np.zeros((34, 34)), np.zeros((5, 5))]
    for i in range(0, len(rows), 4):
        values = [read(root, r) for r in rows[i : i + 4]]
        _, latent = features(model, values)
        data = torch.from_numpy(np.stack([a[:, :, :4] for a in values])).to(
            model.device
        )
        data = data.permute(0, 3, 1, 2).float() / 255
        aligned = F.interpolate(
            data, size=latent.shape[-2:], mode="bilinear", align_corners=False
        )
        for total, x in zip(sums, [latent, aligned[:, :3]]):
            z = torch.cat([design(x), aligned[:, 3:]], 1)[:, :, ::8, ::8]
            z = (
                z.permute(0, 2, 3, 1)
                .reshape(-1, z.shape[1])
                .cpu()
                .numpy()
                .astype(float)
            )
            total += z.T @ z
    return sums


def fit_heads(model, root, train):
    dest = root / "heads"
    dest.mkdir(exist_ok=True)
    checksums = [
        hashlib.sha256(p.read_bytes()).hexdigest()
        for p in [Path(model.source), Path(model.source).with_name("refiner_fold_0.pt")]
    ]
    stats = []
    for i in sorted({r["shard"] for r in train}):
        rows = [r for r in train if r["shard"] == i]
        key = hashlib.sha256(json.dumps([checksums, rows]).encode()).hexdigest()
        path = dest / f"{key}.npz"
        if not path.exists():
            np.savez(path, *fit_stats(model, root, rows))
        with np.load(path) as data:
            stats.append([data["arr_0"], data["arr_1"]])
    ridge = [sum(t) for t in zip(*stats)]
    return {
        "head": solve(ridge[0]),
        "rgb": solve(ridge[1]),
        "mean": ridge[1][0, -1] / ridge[1][0, 0],
        "sha256": checksums,
    }


@torch.inference_mode()
def predict(model, images, heads):
    old, latent = features(model, images)
    rgb = torch.from_numpy(np.stack([a[:, :, :3] for a in images])).to(model.device)

    def linear(x, key):
        w = torch.as_tensor(heads[key], device=model.device)
        return F.conv2d(design(x), w.view(1, -1, 1, 1)).clamp(0, 1)

    tuned = linear(latent, "head")
    return {
        "original": old,
        "constant": torch.full_like(old, float(heads["mean"])),
        "rgb_ridge": linear(rgb.permute(0, 3, 1, 2).float() / 255, "rgb"),
        "refit": F.interpolate(
            tuned, size=old.shape[-2:], mode="bilinear", align_corners=False
        ),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--device", default="mps")
    args = parser.parse_args()
    rows = json.loads((args.root / CACHE / "manifest.json").read_text())["rows"]
    print(fit_heads(legacy(args.device), args.root, split(rows)[0]))
