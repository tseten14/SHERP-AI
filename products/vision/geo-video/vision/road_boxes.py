"""Add conservative camera-training-only pseudo-boxes supported by comma10k movable masks."""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from ultralytics import YOLO

from .real_objects import verify_seed


def prepare(root, device):
    verify_seed(root / "yolo11n.pt")
    net = YOLO(root / "yolo11n.pt")
    names = json.loads((root / "lane-split.json").read_text())["train"]
    accepted = {}
    for start in range(0, len(names), 8):
        group = names[start : start + 8]
        images = [cv2.imread(str(root / "imgs" / Path(p).name)) for p in group]
        results = net.predict(
            images, device=device, imgsz=640, conf=0.20, verbose=False
        )
        for name, image, out in zip(group, images, results, strict=True):
            mask = cv2.imread(str(root / name))
            moving = np.all(mask == [102, 255, 0], axis=2).astype(np.uint8)
            h, w = moving.shape
            n, cc, stats, _ = cv2.connectedComponentsWithStats(moving)
            labels = []
            covered = np.zeros_like(moving)
            used = set()
            for xy, cl, conf in zip(
                out.boxes.xyxy.cpu().numpy(),
                out.boxes.cls.tolist(),
                out.boxes.conf.tolist(),
                strict=True,
            ):
                l, t, r, b = np.rint(xy).astype(int)
                l, t = max(0, l), max(0, t)
                r, b = min(w, r), min(h, b)
                if r <= l or b <= t:
                    continue
                if int(cl) in (0, 1, 2, 3, 5, 7):
                    ids = np.bincount(cc[t:b, l:r].ravel(), minlength=n)
                    if n < 2:
                        continue
                    k = 1 + int(np.argmax(ids[1:]))
                    x, y, cw, ch, area = stats[k]
                    intersection = max(0, min(r, x + cw) - max(l, x)) * max(
                        0, min(b, y + ch) - max(t, y)
                    )
                    iou = intersection / max(
                        1, (r - l) * (b - t) + cw * ch - intersection
                    )
                    if conf < 0.55 or k in used or iou < 0.60 or ids[k] / area < 0.8:
                        continue
                    # Use the extent of the human-labeled component for box regression.
                    l, t, r, b = int(x), int(y), int(x + cw), int(y + ch)
                    covered[cc == k] = 1
                    used.add(k)
                elif conf < 0.55:
                    continue
                labels.append(
                    [
                        int(cl),
                        (r + l) / 2 / w,
                        (b + t) / 2 / h,
                        (r - l) / w,
                        (b - t) / h,
                    ]
                )
            remaining = (moving & (1 - covered)).astype(np.uint8)
            sizes = cv2.connectedComponentsWithStats(remaining)[2][1:, cv2.CC_STAT_AREA]
            if sizes.size and sizes.max() > max(80, 0.0002 * h * w):
                continue
            stem = "road_" + Path(name).stem
            dest = root / "objects"
            # Cap empty road scenes so parked, passing and distant actors remain represented.
            if not used and sum(not r["moving"] for r in accepted.values()) >= 38:
                continue
            cv2.imwrite(
                str(dest / "images" / "train" / (stem + ".jpg")),
                image,
                [cv2.IMWRITE_JPEG_QUALITY, 95],
            )
            (dest / "labels" / "train" / (stem + ".txt")).write_text(
                "".join(" ".join(map(str, row)) + "\n" for row in labels)
            )
            accepted[name] = {"moving": len(used), "class_ids": [r[0] for r in labels]}
    (root / "road-box-sources.json").write_text(json.dumps(accepted, indent=2))
    print(
        len(accepted),
        "road training frames,",
        sum(r["moving"] for r in accepted.values()),
        "mask-supported moving boxes",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("data", type=Path)
    p.add_argument("--device", default="cpu")
    a = p.parse_args()
    prepare(a.data.resolve(), a.device)
