"""Validation-only follow-up. Do not use these runs to reselect on scene 09."""

import argparse
import json
from pathlib import Path

import torch
import torch.nn.functional as F

from spatial import SpatialNet

from .train import CACHE, TRIALS, batches, split


@torch.no_grad()
def check(root, device):
    rows = json.loads((root / CACHE / "manifest.json").read_text())["rows"]
    val = split(rows)[1]
    models = {}
    out = root / "runs"
    for trial in TRIALS:
        ckpt = torch.load(out / f"{trial}.pt", map_location="cpu", weights_only=True)
        model = SpatialNet(ckpt["vegetation"])
        model.load_state_dict(ckpt["weights"])
        models[trial] = model.to(device).eval()
    selected = torch.load(
        out / "segfly.spatial.pt", map_location="cpu", weights_only=True
    )["trial"]
    stats = {}
    for x, y in batches(root, val, device):
        predictions = {k: m(x)[0] for k, m in models.items()}
        predictions["ensemble"] = torch.stack(list(predictions.values())).mean(0)
        multi = [predictions[selected]]
        for size in [(128, 160), (256, 320)]:
            low = F.interpolate(x.cpu(), size, mode="bilinear", antialias=True).to(
                device
            )
            pred = F.interpolate(
                models[selected](low)[0],
                x.shape[-2:],
                mode="bilinear",
                align_corners=False,
            )
            predictions[str(size[1])] = pred
            multi.append(pred)
        predictions["three_scales"] = torch.stack(multi).mean(0)
        for k, pred in predictions.items():
            d = (pred * 255).round() - (y * 255).round()
            stats.setdefault(k, []).append(
                torch.stack(
                    [
                        d.square().mean((1, 2, 3)),
                        d.abs().mean((1, 2, 3)),
                        d.mean((1, 2, 3)),
                    ],
                    1,
                )
            )
    result = {}
    for k, values in stats.items():
        mse, mae, bias = torch.cat(values).mean(0).tolist()
        result[k] = {"rmse": mse**0.5, "mae": mae, "bias": bias}
    print(result)
    (out / "validation-ensembles.json").write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--device", default="mps")
    args = parser.parse_args()
    check(args.root, args.device)
