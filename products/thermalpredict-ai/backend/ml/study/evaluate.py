"""Compare identical fields of view at native reference resolution."""

import argparse
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from spatial import load_spatial, outside_domain

from .baselines import fit_heads, legacy, predict
from .prepare import CACHE, original, pack
from .train import read, split

COVER = {
    1: "road",
    2: "walkway",
    3: "dirt",
    4: "gravel",
    6: "grass",
    7: "vegetation",
    8: "tree",
    9: "obstacle",
    13: "vehicle",
    14: "water",
    16: "building",
    17: "roof",
    33: "parking",
    34: "construction",
    36: "truck",
}


def summary(n, s, ss, e, ae, se):
    r2 = 1 - se / (ss - s * s / n) if ss > s * s / n else None
    return {
        "pixels": int(n),
        "rmse": float(np.sqrt(se / n)),
        "mae": ae / n,
        "bias": e / n,
        "r2": r2,
    }


def errors(y, p):
    x = y.astype(np.float64)
    d = p - x
    return np.array(
        [x.size, x.sum(), (x * x).sum(), d.sum(), np.abs(d).sum(), (d * d).sum()]
    )


def hot(image):
    # Per-frame upper decile, include ties; constant frames have no localized peak.
    hist = np.bincount(image.ravel(), minlength=256)
    if np.count_nonzero(hist) < 2:
        return np.zeros_like(image, dtype=bool)
    return image >= np.searchsorted(hist.cumsum(), 0.9 * image.size)


def contrasts(image):
    a = image.astype(np.float32)
    return np.stack(
        (a[..., 4:, 4:] - a[..., 4:, :-4], a[..., 4:, 4:] - a[..., :-4, 4:])
    )


class Scores:
    def __init__(self):
        self.sums = np.zeros(6)
        self.groups = {}
        self.texture = np.zeros(3)
        self.peaks = np.zeros(3)
        self.frames = []
        self.intervals = np.zeros(2)
        self.ood = 0

    def add(self, y, p, label, radius=None, flag=False, strata=()):
        stats = errors(y, p)
        self.sums += stats
        for category in strata:
            self.groups.setdefault(category, np.zeros(6))[:] += stats
        self.frames.append(float(np.sqrt(stats[-1] / stats[0])))
        truth, pred = hot(y), hot(p)
        self.peaks += [(truth & pred).sum(), truth.sum(), pred.sum()]
        a, b = contrasts(y), contrasts(p)
        self.texture += [(a * b).sum(), (a * a).sum(), (b * b).sum()]
        if radius is not None:
            self.intervals += [
                (np.abs(y.astype(int) - p) <= radius).sum(),
                radius.sum(),
            ]
            self.ood += int(flag)
        if label is None:
            return
        # Joint bins let us derive class and intensity errors in one pass.
        t = y.astype(float).ravel()
        d = p.ravel() - t
        g = label.astype(np.intp).ravel() * 4 + (y.ravel() // 64)
        totals = np.stack(
            [
                np.bincount(g, weights=v, minlength=1024).reshape(256, 4)
                for v in (None, t, t * t, d, np.abs(d), d * d)
            ]
        )
        for group, names in (
            (totals.sum(2), COVER),
            (totals.sum(1), {i: f"bin{i}" for i in range(4)}),
        ):
            for key, name in names.items():
                if group[0, key]:
                    self.groups.setdefault(name, np.zeros(6))[:] += group[:, key]

    def result(self):
        cross, aa, bb = self.texture
        tp, pos, guessed = self.peaks
        result = dict(
            **summary(*self.sums),
            frames=len(self.frames),
            p90_frame_rmse=float(np.quantile(self.frames, 0.9)),
            contrast_cosine=cross / np.sqrt(aa * bb) if aa * bb else None,
            hotspot_iou=tp / (pos + guessed - tp) if pos + guessed else None,
            groups={k: summary(*v) for k, v in self.groups.items()},
        )
        if self.intervals[1]:
            result.update(
                coverage=self.intervals[0] / self.sums[0],
                mean_radius=self.intervals[1] / self.sums[0],
                flagged=self.ood,
            )
        return result


def to_byte(x):
    return (255 * x.clamp(0, 1)).round().byte().cpu().numpy()[:, 0]


@torch.inference_mode()
def evaluate(root, rows, name, baseline, heads, model):
    device = baseline.device
    metrics = {}
    report = root / "runs"
    if not rows:
        raise ValueError(f"No rows for {name}")
    with ThreadPoolExecutor(3) as pool:
        for i in range(0, len(rows), 4):
            images = [
                pack(original(r))[0] if isinstance(r, Path) else read(root, r)
                for r in rows[i : i + 4]
            ]
            rgb = (
                torch.from_numpy(np.stack([a[:, :, :3] for a in images]))
                .to(device)
                .permute(0, 3, 1, 2)
                .float()
                / 255
            )
            output = predict(baseline, images, heads)
            output["spatial"], scale = model(rgb)
            low = model(
                F.interpolate(
                    rgb.cpu(), (205, 256), mode="bilinear", antialias=True
                ).to(device)
            )[0]
            output["coarse"] = F.interpolate(
                low, rgb.shape[-2:], mode="bilinear", align_corners=False
            )
            flagged = outside_domain(model, rgb).cpu().tolist()
            radii = to_byte(scale * model.scale)
            values = {k: to_byte(v) for k, v in output.items()}
            for j, image in enumerate(images):
                jobs = []
                row = rows[i + j]
                strata = [] if isinstance(row, Path) else [row["altitude"]]
                if not isinstance(row, Path) and row.get("buffered"):
                    strata.append("buffered")
                for key, v in values.items():
                    label = image[:, :, 4] if key in {"original", "spatial"} else None
                    jobs.append(
                        pool.submit(
                            metrics.setdefault(key, Scores()).add,
                            image[:, :, 3],
                            v[j],
                            label,
                            radii[j] if key == "spatial" else None,
                            flagged[j],
                            strata,
                        )
                    )
                for job in jobs:
                    job.result()
                if i + j in {0, len(rows) // 2, len(rows) - 1}:
                    np.savez(
                        report / f"{name}-{i + j}.npz",
                        rgb=image[:, :, :3],
                        observed=image[:, :, 3],
                        original=values["original"][j],
                        spatial=values["spatial"][j],
                        radius=radii[j],
                    )
            if i % 80 == 0:
                print(name, i, len(rows), flush=True)
    results = {k: m.result() for k, m in metrics.items()}
    (report / f"{name}.json").write_text(json.dumps(results, indent=2, allow_nan=False))
    print(name, {k: r["rmse"] for k, r in results.items()}, flush=True)


def run(root, device, local):
    manifest = (root / CACHE / "manifest.json").read_bytes()
    rows = json.loads(manifest)["rows"]
    train, val, _, test = split(rows)
    # Sensitivity check against possible footprint overlap with development.
    # Local equirectangular approximation near 48.75 degrees north.
    dev = np.array([[r["lat"], r["lon"]] for r in rows if r["scene"] == "scene_04"])
    for r in test:
        delta = (dev - [r["lat"], r["lon"]]) * [111000, 73000]
        r["buffered"] = np.linalg.norm(delta, axis=1).min() > 150
    path = root / "runs/segfly.spatial.pt"
    if (
        torch.load(path, map_location="cpu", weights_only=True)["manifest"]
        != hashlib.sha256(manifest).hexdigest()
    ):
        raise ValueError("Checkpoint does not match manifest")
    model = load_spatial(path, device)
    baseline = legacy(device)
    heads = fit_heads(baseline, root, train)
    evaluate(root, val, "validation", baseline, heads, model)
    evaluate(root, test, "test", baseline, heads, model)
    if local:
        rows = sorted(
            p for p in (local / "RGB").glob("*.JPG") if not 57 <= int(p.stem) <= 86
        )
        evaluate(root, rows, "ann-arbor", baseline, heads, model)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--device", default="mps")
    parser.add_argument("--local", type=Path)
    args = parser.parse_args()
    run(args.root, args.device, args.local)
