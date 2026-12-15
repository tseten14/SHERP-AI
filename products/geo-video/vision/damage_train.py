"""GeoVision pavement specialist. Predict coarse regions intersecting annotated VOC boxes."""

import argparse
import hashlib
import json
import os
import time
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
import torch
from defusedxml import ElementTree
from safetensors.torch import load_file, save_file
from torch import nn
from torch.nn import functional as F

from .data import LAB
from .network import Pyramid, block
from .rdd import INDEX, subset

CODES = ("D00", "D10", "D20", "D40")
ROOT = LAB / "pavement"


def grid(xml, shape):
    root = ElementTree.fromstring(xml)
    h, w = shape
    if int(root.findtext("size/width")) != w or int(root.findtext("size/height")) != h:
        raise ValueError("Dimensions")
    labels = np.zeros((4, 24, 24), np.float32)
    counts = np.zeros(4, int)
    for obj in root.findall("object"):
        code = obj.findtext("name")
        if code not in CODES:
            continue
        x, y, r, b = [
            float(obj.findtext("bndbox/" + key))
            for key in ("xmin", "ymin", "xmax", "ymax")
        ]
        if not (0 <= x < r <= w and 0 <= y < b <= h):
            raise ValueError("Box")
        k = CODES.index(code)
        counts[k] += 1
        labels[
            k,
            int(y * 24 / h) : int(np.ceil(b * 24 / h)),
            int(x * 24 / w) : int(np.ceil(r * 24 / w)),
        ] = 1
    return labels, counts


def read(countries, seen):
    rows = []
    info = {}
    for country in countries:
        annotations = {}
        counts = np.zeros(4, int)
        invalid = duplicates = 0
        for name, data in subset(country):
            key = Path(name).stem
            if name.endswith(".xml"):
                annotations[key] = data
                continue
            image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                raise ValueError("Corrupt RDD image")
            try:
                labels, n = grid(annotations[key], image.shape[:2])
            except ValueError:
                invalid += 1
                continue
            x = cv2.resize(image, (192, 192), interpolation=cv2.INTER_AREA)
            key = hashlib.sha256(x.tobytes()).digest()
            if key in seen:
                duplicates += 1
                continue
            seen.add(key)
            rows.append((x.transpose(2, 0, 1), labels))
            counts += n
        info[country] = {
            "boxes": counts.tolist(),
            "invalid": invalid,
            "duplicates": duplicates,
        }
    print(info, flush=True)
    return [torch.from_numpy(np.stack(values)) for values in zip(*rows)], info


def score(truth, probs, thresholds=None):
    stats = {}
    for k, code in enumerate(CODES):
        y = truth[:, k] > 0

        def metric(t, k=k, y=y):
            positive = probs[:, k] >= t
            tp = int((positive & y).sum())
            return {
                "threshold": float(t),
                "iou": tp / max(1, int((positive | y).sum())),
                "recall": tp / max(1, int(y.sum())),
                "precision": tp / int(positive.sum()) if positive.any() else None,
                "false_positive_frames": int(
                    (positive.any((1, 2)) & ~y.any((1, 2))).sum()
                ),
                "negative_frames": int((~y.any((1, 2))).sum()),
            }

        stats[code] = (
            metric(thresholds[code]["threshold"])
            if thresholds
            else max(
                (metric(t) for t in np.arange(0.05, 1, 0.05)), key=lambda m: m["iou"]
            )
        )
    return stats


def train(device, epochs):
    if os.getenv("PYTORCH_ENABLE_MPS_FALLBACK") == "1":
        raise ValueError("Silent fallback disabled")
    ROOT.mkdir(parents=True, exist_ok=True)
    if (ROOT / "release.json").exists():
        raise FileExistsError("Archive the previous pavement run first")
    torch.set_num_threads(2)
    torch.manual_seed(32)
    cv2.setNumThreads(1)
    seen = set()
    (images, y), info = read(["India", "Japan"], seen)
    (vx, vy), meta = read(["Czech"], seen)
    info.update(meta)

    class Pavement(nn.Sequential):
        def forward(self, x):
            return self[2](self[1](self[0](x)[2]))

    model = Pavement(Pyramid(), block(32, 32), nn.Conv2d(32, 4, 1)).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=0.002)
    pos = (
        (1 / y.mean((0, 2, 3)).clamp_min(0.001) - 1)
        .sqrt()
        .clamp(1, 15)
        .view(4, 1, 1)
        .to(device)
    )
    history = []
    best = -1
    start = time.monotonic()
    weights = ROOT / "best.safetensors"
    for ep in range(epochs):
        total = 0
        model.train()
        for i in torch.randperm(len(y)).split(16):
            opt.zero_grad()
            x = images[i].float() / 255
            target = y[i]
            if torch.rand(1).item() < 0.5:
                x, target = x.flip(3), target.flip(3)
            loss = F.binary_cross_entropy_with_logits(
                model(x.to(device)), target.to(device), pos_weight=pos
            )
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 5, error_if_nonfinite=True)
            opt.step()
            total += loss.item() * len(i)
        model.eval()
        with torch.no_grad():
            preds = torch.cat(
                [
                    model(x.to(device).float() / 255).sigmoid().cpu()
                    for x in vx.split(16)
                ]
            ).numpy()
        valid = score(vy.numpy(), preds)
        mean = float(np.mean([m["iou"] for m in valid.values()]))
        history.append(
            {"epoch": ep + 1, "train": total / len(y), "validation_miou": mean}
        )
        print(history[-1], flush=True)
        if mean > best:
            best, selected, thresholds = mean, ep + 1, valid
            save_file(
                {k: v.cpu().contiguous() for k, v in model.state_dict().items()},
                str(weights),
            )
        elif ep + 1 - selected >= 5:
            break
    elapsed = time.monotonic() - start
    model.cpu().eval()
    model.load_state_dict(load_file(str(weights)))
    graph = ROOT / "model.onnx"
    torch.onnx.export(
        model,
        (vx[:1].float() / 255,),
        str(graph),
        input_names=["image"],
        opset_version=18,
        external_data=False,
    )
    cfg = ort.SessionOptions()
    cfg.intra_op_num_threads = 2
    runtime = ort.InferenceSession(str(graph), cfg, providers=["CPUExecutionProvider"])

    def predict(images):
        return torch.from_numpy(
            np.concatenate(
                [
                    runtime.run(None, {"image": x.numpy().astype(np.float32) / 255})[0]
                    for x in images.split(1)
                ]
            )
        )

    with torch.no_grad():
        error = float(
            (predict(vx) - torch.cat([model(x.float() / 255) for x in vx.split(16)]))
            .abs()
            .max()
        )
    if not error < 0.001:
        raise ValueError("ONNX drift")
    results = {}
    for country in ["United_States", "China_MotorBike"]:
        (ix, iy), meta = read([country], seen)
        info.update(meta)
        results[country] = score(iy.numpy(), predict(ix).sigmoid().numpy(), thresholds)
    digest = lambda file: hashlib.sha256(file.read_bytes()).hexdigest()
    report = {
        "data_sha256": digest(INDEX),
        "device": device,
        "seed": 32,
        "torch": str(torch.__version__),
        "train_seconds": elapsed,
        "examples": len(y),
        "splits": info,
        "curve": history,
        "selected_epoch": selected,
        "validation": thresholds,
        "test": results,
        "onnx_max_delta": error,
        "onnx_sha256": digest(graph),
        "checkpoint_sha256": digest(weights),
        "parameters": sum(p.numel() for p in model.parameters()),
    }
    (ROOT / "release.json").write_text(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--device", choices=["cpu", "mps"], default="cpu")
    parser.add_argument("--epochs", type=int, default=18)
    args = parser.parse_args()
    train(args.device, args.epochs)
