"""Run with python -m vision.train. The test splits are inaccessible during fit."""

import argparse
import hashlib
import json
import os
import time

import torch
from safetensors.torch import load_file, save_file

from .data import LAB, VERSION, cache
from .network import GeoVision, losses


def batch(arrays, idx, device, augment=None):
    x, *y = [a[idx].to(device) for a in arrays]
    x = x.float() / 255
    if augment is not None:
        gain = torch.rand(len(idx), 1, 1, 1, generator=augment).to(device) * 0.3 + 0.85
        x = (x * gain).clamp(0, 1)
    return x, y


def fingerprint(arrays):
    digest = hashlib.sha256()
    for tensor in arrays:
        data = tensor.contiguous().numpy()
        digest.update(str((data.dtype, data.shape)).encode())
        digest.update(memoryview(data).cast("B"))
    return digest.hexdigest()


def initialize(net, args):
    if not args.encoder:
        return None
    source = LAB / args.encoder / "best.safetensors"
    if not source.resolve().is_relative_to(LAB):
        raise ValueError("Encoder outside local lab")
    weights = load_file(str(source))
    shared = {
        name.removeprefix("shared."): value
        for name, value in weights.items()
        if name.startswith("shared.")
    }
    for encoder in [net.shared, net.object_encoder]:
        if encoder is not None:
            encoder.load_state_dict(shared, strict=True)
            encoder.requires_grad_(not args.freeze_encoder)
    return hashlib.sha256(source.read_bytes()).hexdigest()


def fit(args):
    if os.environ.get("PYTORCH_ENABLE_MPS_FALLBACK") == "1":
        raise RuntimeError("Disable silent MPS fallback")
    if args.device == "mps" and not torch.backends.mps.is_available():
        raise RuntimeError("Select --device cpu explicitly")
    torch.manual_seed(args.seed)
    torch.set_num_threads(2)
    device = args.device
    if args.dataset:
        from .records import imported

        arrays = lambda split: imported(args.dataset, split)
    else:
        arrays = cache
    train, val = (
        [torch.from_numpy(a) for a in arrays(s)] for s in ("train", "validation")
    )
    out = LAB / args.run
    if not out.resolve().is_relative_to(LAB) or out.resolve() == LAB:
        raise ValueError("Use a local run name")
    out.mkdir(exist_ok=True, parents=True)
    net = GeoVision(args.separate)
    source_hash = initialize(net, args)
    net.to(device)
    opt = (torch.optim.AdamW if args.optimizer == "adamw" else torch.optim.Adam)(
        net.parameters(), lr=args.lr
    )
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(
        opt, args.epochs, eta_min=args.lr * 0.05
    )
    weights = torch.tensor(args.weights, device=device)
    config = {
        **vars(args),
        "torch": str(torch.__version__),
        "generator": VERSION if not args.dataset else "manifest",
        "encoder_sha256": source_hash,
        "frozen": [k for k, p in net.named_parameters() if not p.requires_grad],
        "parameters": sum(p.numel() for p in net.parameters()),
    }
    config.pop("resume")
    config["data"] = {
        s: fingerprint(a) for s, a in [("train", train), ("validation", val)]
    }
    history = []
    best = float("inf")
    checkpoint = out / "latest.pt"
    last_best = -1
    if args.resume:
        saved = torch.load(checkpoint, weights_only=True, map_location="cpu")
        if saved["config"] != config:
            raise ValueError("Resume requires identical settings and data")
        history = saved["history"]
        best = saved["best"]
        last_best = saved["last_best"]
        net.load_state_dict(saved["model"])
        opt.load_state_dict(saved["optimizer"])
        schedule.load_state_dict(saved["scheduler"])
    elif (out / "config.json").exists():
        raise FileExistsError("New run name or --resume required")
    (out / "config.json").write_text(json.dumps(config, indent=2))
    print(config, flush=True)
    for epoch in range(len(history), args.epochs):
        start = time.monotonic()
        g = torch.Generator().manual_seed(args.seed + epoch)
        chunks = torch.randperm(len(train[0]), generator=g).split(args.batch)
        net.train()
        if args.freeze_encoder:
            net.shared.eval()
            if net.object_encoder is not None:
                net.object_encoder.eval()
        opt.zero_grad(set_to_none=True)
        total = torch.zeros(5, device=device)
        for j, idx in enumerate(chunks):
            x, y = batch(train, idx, device, g)
            with torch.autocast(device, dtype=torch.bfloat16, enabled=args.amp):
                cost = losses(net(x), y)
            total += cost.detach() * len(idx)
            count = min(
                args.accumulate, len(chunks) - j // args.accumulate * args.accumulate
            )
            ((cost * weights).sum() / count).backward()
            if (j + 1) % args.accumulate == 0 or j == len(chunks) - 1:
                torch.nn.utils.clip_grad_norm_(
                    net.parameters(), 5, error_if_nonfinite=True
                )
                opt.step()
                opt.zero_grad(set_to_none=True)
        net.eval()
        with torch.inference_mode():
            valid = torch.zeros(5, device=device)
            for idx in torch.arange(len(val[0])).split(args.batch):
                x, y = batch(val, idx, device)
                valid += losses(net(x), y) * len(idx)
            valid /= len(val[0])
            score = float((valid * weights).sum().item())
        if not torch.isfinite(valid).all():
            raise RuntimeError("Nonfinite validation loss")
        entry = {
            "epoch": epoch + 1,
            "lr": schedule.get_last_lr()[0],
            "train": (total / len(train[0])).tolist(),
            "validation": valid.tolist(),
            "score": score,
            "seconds": time.monotonic() - start,
        }
        history.append(entry)
        print(epoch + 1, round(score, 4), round(entry["seconds"], 2), flush=True)
        schedule.step()
        if score < best:
            last_best, best = epoch, score
            save_file(
                {k: v.cpu().contiguous() for k, v in net.state_dict().items()},
                str(out / "best.safetensors"),
            )
        (out / "curve.json").write_text(json.dumps(history, indent=2))
        torch.save(
            {
                "model": net.state_dict(),
                "optimizer": opt.state_dict(),
                "scheduler": schedule.state_dict(),
                "config": config,
                "history": history,
                "best": best,
                "last_best": last_best,
            },
            out / "pending.pt",
        )
        (out / "pending.pt").replace(checkpoint)
        if epoch - last_best >= args.patience:
            break


def arguments(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("run")
    p.add_argument("--dataset")
    p.add_argument(
        "--encoder", help="Trusted local GeoVision run with compatible shared weights"
    )
    p.add_argument("--encoder-license", help="Reviewed source and terms")
    p.add_argument("--freeze-encoder", action="store_true")
    p.add_argument("--device", choices=["cpu", "mps"], default="cpu")
    p.add_argument("--weights", nargs=5, type=float, default=[1.0, 1.5, 2.0, 2.0, 1.0])
    p.add_argument("--optimizer", choices=["adam", "adamw"], default="adamw")
    p.add_argument("--lr", type=float, default=0.003)
    for key, value in [
        ("seed", 487),
        ("batch", 24),
        ("epochs", 24),
        ("accumulate", 1),
        ("patience", 6),
    ]:
        p.add_argument("--" + key, type=int, default=value)
    for flag in ["amp", "separate", "resume"]:
        p.add_argument("--" + flag, action="store_true")
    args = p.parse_args(argv)
    if (args.encoder or args.freeze_encoder or args.encoder_license) and not (
        args.encoder and args.encoder_license
    ):
        p.error("Transfer needs --encoder and --encoder-license")
    if not args.run.isidentifier() or (
        args.encoder and not args.encoder.isidentifier()
    ):
        p.error("Use simple local run names")
    if min(args.epochs, args.batch, args.accumulate, args.patience) < 1:
        p.error("positive settings required")
    return args


if __name__ == "__main__":
    fit(arguments())
