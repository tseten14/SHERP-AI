"""Adapt the original GeoVision pyramid and decoder to real dashcam lane and road masks."""

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from safetensors.torch import load_file, save_file
from torch import nn
from torch.nn import functional as F

from .network import Pyramid, block


class RoadPaint(nn.Module):
    def __init__(self):
        super().__init__()
        self.shared = Pyramid()
        self.decode4 = block(52, 20)
        self.decode2 = nn.Sequential(block(32, 16), nn.Conv2d(16, 2, 1))

    def forward(self, x):
        a, b, c = self.shared(x)
        up = self.decode4(torch.cat([b, F.interpolate(c, scale_factor=2)], 1))
        return self.decode2(torch.cat([a, F.interpolate(up, scale_factor=2)], 1))


def load_split(root, names):
    imgs, targets = [], []
    for name in names:
        with np.load(root / "lanes" / (Path(name).name + ".npz")) as a:
            imgs.append(a["image"].transpose(2, 0, 1))
            targets.append(np.stack([a["lane"], a["road"]]))
    return torch.from_numpy(np.stack(imgs)), torch.from_numpy(np.stack(targets))


def augment(x, y):
    # Warp both grids with the same normalized coordinates; reflection avoids padded edges.
    n = len(x)
    affine = x.new_zeros(n, 2, 3)

    def rand():
        return torch.rand(n, device=x.device)

    affine[:, 0, 0] = torch.where(rand() < 0.5, -1, 1) * (0.82 + 0.28 * rand())
    affine[:, 1, 1] = 0.80 + 0.32 * rand()
    affine[:, 0, 2] = (rand() - 0.5) * 0.25
    affine[:, 1, 2] = (rand() - 0.5) * 0.25

    def warp(a):
        return F.grid_sample(
            a,
            F.affine_grid(affine, a.shape, align_corners=False),
            align_corners=False,
            padding_mode="reflection",
        )

    x = warp(x)
    gain = (0.70 + 0.60 * rand())[:, None, None, None]
    return (x * gain + (rand()[:, None, None, None] - 0.5) * 0.12).clamp(0, 1), warp(y)


@torch.no_grad()
def score(net, data, device):
    net.eval()
    inter = np.zeros(2)
    union = np.zeros(2)
    for x, y in zip(data[0].split(12), data[1].split(12)):
        pred = net(x.to(device).float() / 255).cpu() > 0
        truth = y >= 128
        inter += (pred & truth).sum((0, 2, 3)).numpy()
        union += (pred | truth).sum((0, 2, 3)).numpy()
    return (inter / np.maximum(1, union)).tolist()


def fit(root, seed_weights, folder, device, epochs):
    torch.set_num_threads(4)
    torch.manual_seed(4071)
    net = RoadPaint()
    state = load_file(str(seed_weights))
    net.load_state_dict(
        {
            k: state[k]
            for k, v in net.state_dict().items()
            if k in state and state[k].shape == v.shape
        },
        strict=False,
    )
    net.to(device)
    split = json.loads((root / "lane-split.json").read_text())
    train, val = (load_split(root, split[k]) for k in ("train", "val"))
    opt = torch.optim.AdamW(net.parameters(), lr=0.002)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, epochs, eta_min=0.00012)
    folder.mkdir(parents=True, exist_ok=True)
    best = -1
    history = []
    for epoch in range(epochs):
        net.train()
        for idx in torch.randperm(len(train[0])).split(12):
            x, y = (a[idx].to(device).float() / 255 for a in train)
            x, y = augment(x, y)
            z = net(x)
            prob = z.sigmoid()
            bce = F.binary_cross_entropy_with_logits(
                z, y, pos_weight=z.new_tensor([3, 1])[:, None, None]
            )
            dice = 1 - (2 * (prob * y).sum((0, 2, 3)) + 1) / (
                prob.sum((0, 2, 3)) + y.sum((0, 2, 3)) + 1
            )
            loss = bce + dice.mean()
            opt.zero_grad()
            loss.backward()
            opt.step()
        schedule.step()
        ious = score(net, val, device)
        history.append(ious)
        metric = ious[0] + 0.25 * ious[1]
        if metric > best:
            best = metric
            save_file(
                {k: v.cpu().contiguous() for k, v in net.state_dict().items()},
                str(folder / "best.safetensors"),
            )
        print(epoch + 1, ious, flush=True)
    net.cpu().load_state_dict(load_file(str(folder / "best.safetensors")))
    net.eval()
    test = score(net, load_split(root, split["test"]), "cpu")
    (folder / "metrics.json").write_text(
        json.dumps(
            {
                "split_counts": {s: len(v) for s, v in split.items()},
                "validation": history,
                "test_iou_lane_road": test,
            },
            indent=2,
        )
    )
    # Keep the local export runnable without training dependencies.
    import onnxruntime as ort

    sample = val[0][:1].float() / 255
    graph = folder / "lanes.onnx"
    torch.onnx.export(
        net,
        sample,
        str(graph),
        opset_version=17,
        input_names=["image"],
        output_names=["lane_road"],
        dynamo=False,
    )
    expected = net(sample).detach().numpy()
    actual = ort.InferenceSession(str(graph), providers=["CPUExecutionProvider"]).run(
        None, {"image": sample.numpy()}
    )[0]
    np.testing.assert_allclose(actual, expected, atol=0.001, rtol=0.001)
    print("Test lane/road IoU", test, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for key in ("data", "seed_weights", "output"):
        p.add_argument(key, type=Path)
    p.add_argument("--device", default="cpu")
    p.add_argument("--epochs", type=int, default=18)
    a = p.parse_args()
    fit(a.data, a.seed_weights, a.output, a.device, a.epochs)
