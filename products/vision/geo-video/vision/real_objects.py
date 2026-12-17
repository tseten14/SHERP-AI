"""Fine-tune YOLO11n on real object annotations. Runtime uses the exported ONNX graph."""

import argparse
import hashlib
from pathlib import Path


def verify_seed(weights):
    if (
        hashlib.sha256(weights.read_bytes()).hexdigest()
        != "0ebbc80d4a7680d14987a577cd21342b65ecfd94632bd9a8da63ae6417644ee1"
    ):
        raise ValueError("Expected the official YOLO11n COCO checkpoint")


def train(root, output, device):
    from ultralytics import YOLO

    weights = root / "yolo11n.pt"
    verify_seed(weights)
    model = YOLO(weights)
    model.train(
        data=str(root / "objects" / "dataset.yaml"),
        epochs=5,
        imgsz=640,
        batch=8,
        workers=0,
        device=device,
        project=str(output),
        name="objects",
        freeze=10,
        optimizer="AdamW",
        lr0=0.00018,
        lrf=0.08,
        warmup_epochs=0.5,
        mosaic=0.25,
        close_mosaic=1,
        seed=78103,
        plots=False,
        amp=False,
    )
    best = YOLO(model.trainer.best)
    best.export(
        format="onnx",
        imgsz=640,
        batch=1,
        opset=17,
        simplify=False,
        dynamic=False,
        device="cpu",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("data", type=Path)
    p.add_argument("runs", type=Path)
    p.add_argument("--device", default="cpu")
    a = p.parse_args()
    train(a.data.resolve(), a.runs.resolve(), a.device)
