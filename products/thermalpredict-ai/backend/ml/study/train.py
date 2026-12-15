"""Scene-disjoint model selection, training and pixel interval calibration."""

import argparse
import hashlib
import json
import random
from functools import lru_cache
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from spatial import FORMAT, SpatialNet, image_stats

from .prepare import CACHE, digest

SEED = 2415
TRIALS = {
    "rgb": (False, 0.002, 0.0),
    "green": (True, 0.002, 0.0),
    "edges": (True, 0.001, 0.15),
}


TRIALS_CONFIG = {
    "seed": SEED,
    "epochs": 6,
    "patience": 2,
    "validation_stride": 3,
    "candidates": {k: list(v) for k, v in TRIALS.items()},
}


@lru_cache(maxsize=12)
def shard(root, i):
    return np.load(root / CACHE / f"{i}.npy", mmap_mode="r")


def read(root, row):
    return shard(root, row["shard"])[row["index"]]


def split(rows):
    train = [r for r in rows if r["scene"] in {"scene_03", "scene_05"}]
    dev = [r for r in rows if r["scene"] == "scene_04"]
    # Partition validation and calibration by position with a geographic gap.
    west, east = np.quantile([r["lon"] for r in dev], [0.4, 0.6])
    val = [r for r in dev if r["lon"] < west]
    cal = [r for r in dev if r["lon"] > east]
    test = [r for r in rows if r["scene"] == "scene_09"]
    if not all((train, val, cal, test)):
        raise ValueError("Incomplete scene split")
    return train, val, cal, test


def patches(root, rows, size, seed):
    """Read shards sequentially and cache just the shuffled crops for one epoch."""
    key = hashlib.sha256(json.dumps([rows, size, seed]).encode()).hexdigest()
    path = root / CACHE / f"{key}.npy"
    if not path.exists():
        rng = random.Random(seed)
        order = list(range(len(rows)))
        rng.shuffle(order)
        tmp = path.with_suffix(".tmp")
        crops = np.lib.format.open_memmap(
            tmp, mode="w+", dtype="uint8", shape=(len(rows), size, size, 4)
        )
        # Assign crop coordinates in shuffled order, then read in file order.
        jobs = []
        for dest, src in enumerate(order):
            jobs.append(
                (
                    src,
                    dest,
                    rng.randint(0, 512 - size),
                    rng.randint(0, 640 - size),
                    rng.random() < 0.5,
                    rng.randrange(4),
                )
            )
        for src, dest, y, x, flip, k in sorted(jobs):
            a = read(root, rows[src])[y : y + size, x : x + size, :4]
            crops[dest] = np.rot90(a[:, ::-1] if flip else a, k)
        del crops
        tmp.replace(path)
    return np.load(path, mmap_mode="r")


def batches(root, rows, device, batch=4, patch=None, seed=SEED):
    bank = patches(root, rows, patch, seed) if patch else None
    for i in range(0, len(rows), batch):
        if bank is None:
            data = np.stack([read(root, r)[:, :, :4] for r in rows[i : i + batch]])
        else:
            data = bank[i : i + batch].copy()
        v = torch.from_numpy(data).to(device).permute(0, 3, 1, 2).float() / 255
        yield v[:, :3], v[:, 3:]


def criterion(pred, scale, y, gradient):
    err = pred - y
    loss = err.square().mean() + 0.15 * err.abs().mean()
    # Detached residuals supervise a separate expected absolute error head.
    loss += 0.1 * F.mse_loss(scale, err.detach().abs())
    if gradient:
        for axis in (-1, -2):
            loss += gradient * err.diff(dim=axis).abs().mean()
    return loss


@torch.no_grad()
def validate(model, root, val, device):
    model.eval()
    mse = []
    for x, y in batches(root, val, device):
        mse.append((model(x)[0] - y).square().mean((1, 2, 3)))
    return torch.cat(mse).mean().sqrt().item() * 255


def fit(root, train, val, device, trial, out, epochs=8, patience=3, initialize=None):
    torch.manual_seed(SEED)
    random.seed(SEED)
    veg, lr, gradient = TRIALS[trial]
    model = SpatialNet(veg).to(device)
    if initialize is not None:
        source = torch.load(initialize, map_location="cpu", weights_only=True)
        model.load_state_dict(source["weights"])
        lr *= 0.5
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.001)
    best = float("inf")
    scores = []
    for epoch in range(1, epochs + 1):
        model.train()
        for x, y in batches(root, train, device, 16, 128, SEED + epoch):
            opt.zero_grad(set_to_none=True)
            loss = criterion(*model(x), y, gradient)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        score = validate(model, root, val, device)
        print(out.name, epoch, score, flush=True)
        if not np.isfinite(score):
            raise ValueError("Nonfinite validation result")
        scores.append(score)
        if score < best:
            best = score
            torch.save(
                {
                    "weights": model.state_dict(),
                    "epoch": epoch,
                    "vegetation": veg,
                    "trial": trial,
                },
                out,
            )
        if epoch - (scores.index(best) + 1) >= patience:
            break
    return scores


@torch.no_grad()
def calibrate(root, train, cal, device, checkpoint):
    model = SpatialNet(checkpoint["vegetation"]).to(device)
    model.load_state_dict(checkpoint["weights"])
    model.eval()
    ratios = []
    for x, y in batches(root, cal, device):
        pred, scale = model(x)
        ratios.append(((pred - y).abs() / scale)[:, :, ::8, ::8].cpu().flatten())
    # Systematic subsampling limits memory. A marginal empirical interval,
    # without an exchangeability guarantee for pixels or out-of-area flights.
    checkpoint["scale"] = torch.quantile(torch.cat(ratios), 0.90).item()
    stats = torch.cat(
        [image_stats(x).cpu() for x, _ in batches(root, train[::4], device)]
    )
    checkpoint["bounds"] = torch.quantile(
        stats, torch.tensor([0.005, 0.995]), dim=0
    ).tolist()
    checkpoint["format"] = FORMAT


def completed_trial(results, trial, path):
    return (
        trial in results["scores"]
        and path.is_file()
        and results.get("checkpoints", {}).get(trial) == digest(path)
    )


def run(root, device, resume=False):
    manifest = (root / CACHE / "manifest.json").read_bytes()
    rows = json.loads(manifest)["rows"]
    train, val, cal, test = split(rows)
    out = root / "runs"
    out.mkdir(exist_ok=True)
    results = {
        "manifest": hashlib.sha256(manifest).hexdigest(),
        "counts": list(map(len, (train, val, cal, test))),
        "scores": {},
    }
    history = out / "training.json"
    if resume and history.is_file():
        previous = json.loads(history.read_text())
        if (
            previous["manifest"] != results["manifest"]
            or previous["trials"] != TRIALS_CONFIG
        ):
            raise ValueError("Data or configuration changed. Start a new run.")
        results = previous
    results["trials"] = TRIALS_CONFIG
    results.setdefault("checkpoints", {})
    for trial in TRIALS:
        path = out / f"{trial}.pt"
        if completed_trial(results, trial, path):
            continue
        results["scores"][trial] = fit(
            root,
            train,
            val[:: TRIALS_CONFIG["validation_stride"]],
            device,
            trial,
            out / f"{trial}.pt",
            epochs=TRIALS_CONFIG["epochs"],
            patience=TRIALS_CONFIG["patience"],
        )
        results["checkpoints"][trial] = digest(path)
        tmp = history.with_suffix(".tmp")
        tmp.write_text(json.dumps(results, indent=2))
        tmp.replace(history)
    choice = min(TRIALS, key=lambda t: min(results["scores"][t]))
    checkpoint = torch.load(out / f"{choice}.pt", map_location="cpu", weights_only=True)
    calibrate(root, train, cal, device, checkpoint)
    checkpoint["manifest"] = results["manifest"]
    torch.save(checkpoint, out / "segfly.spatial.pt")
    print(choice, checkpoint["epoch"], checkpoint["scale"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument(
        "--device", default="mps" if torch.backends.mps.is_available() else "cpu"
    )
    parser.add_argument(
        "--resume", action="store_true", help="Reuse completed trials for this manifest"
    )
    args = parser.parse_args()
    run(args.root, args.device, args.resume)
