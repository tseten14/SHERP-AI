"""Prepare reproducible local training subsets. Run from the training directory."""

import argparse
import json
import math
import random
import subprocess
import zipfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

COMMA = "https://raw.githubusercontent.com/commaai/comma10k/6c205fe4c43cc53b2b1befafb1060d0606555027/"
COCO = "https://s3.amazonaws.com/images.cocodataset.org/"
CATEGORIES = (
    1,
    2,
    3,
    4,
    6,
    8,
    10,
    13,
)  # COCO category IDs, not contiguous head indices


def fetch(url, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        pending = path.with_suffix(path.suffix + ".part")
        subprocess.run(
            [
                "curl",
                "-fLsS",
                "--retry",
                "4",
                "--max-time",
                "150",
                url,
                "-o",
                str(pending),
            ],
            check=True,
        )
        pending.replace(path)
    return path


def lane_dataset(root):
    paths = (
        fetch(COMMA + "files_trainable", root / "trainable").read_text().splitlines()
    )
    groups = defaultdict(list)
    for p in paths:
        if p.startswith("masks/"):
            groups[Path(p).stem.split("_")[1]].append(p)
    keys = sorted(groups)
    rng = random.Random(78103)
    rng.shuffle(keys)
    # Entire camera IDs are held together, including repeated routes from each camera.
    splits = {}
    for split, devices, count in [
        ("train", keys[len(keys) // 4 :], 600),
        ("val", keys[: len(keys) // 8], 84),
        ("test", keys[len(keys) // 8 : len(keys) // 4], 96),
    ]:
        pool = sorted(p for k in devices for p in groups[k])
        splits[split] = rng.sample(pool, min(count, len(pool)))

    def prepare(p):
        name = Path(p).name
        target = root / "lanes" / (name + ".npz")
        if target.exists():
            return
        image = cv2.imread(str(fetch(COMMA + "imgs/" + name, root / "imgs" / name)))
        mask = cv2.imread(str(fetch(COMMA + p, root / p)))
        if image is None or mask is None or mask.shape != image.shape:
            raise ValueError(f"Image/mask mismatch: {name}")

        # Preserve fractional lane coverage when reducing thin paint to the output grid.
        def coverage(color):
            match = np.all(mask == color, axis=2).astype(np.uint8) * 255
            return cv2.resize(match, (192, 112), interpolation=cv2.INTER_AREA)

        lane = coverage([0, 0, 255])
        road = cv2.add(lane, coverage([32, 32, 64]))
        target.parent.mkdir(exist_ok=True)
        np.savez_compressed(
            target,
            image=cv2.resize(image, (384, 224), interpolation=cv2.INTER_AREA),
            lane=lane,
            road=road,
        )

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(prepare, [p for group in splits.values() for p in group]))
    (root / "lane-split.json").write_text(json.dumps(splits, indent=2))


def object_dataset(root):
    source = fetch(
        COCO + "annotations/annotations_trainval2017.zip", root / "annotations.zip"
    )
    with zipfile.ZipFile(source) as arc:
        doc = json.loads(arc.read("annotations/instances_val2017.json"))
    cats = sorted(doc["categories"], key=lambda c: c["id"])
    indices = {c["id"]: i for i, c in enumerate(cats)}
    imgs = {i["id"]: i for i in doc["images"]}
    anns = defaultdict(list)
    for a in doc["annotations"]:
        anns[a["image_id"]].append(a)
    rng = random.Random(1377)
    ids = sorted(imgs)
    rng.shuffle(ids)
    splits = {}
    # Split before balancing and include background scenes as hard negatives.
    for split, pool, quota in [
        ("train", ids[1000:], 78),
        ("val", ids[:500], 14),
        ("test", ids[500:1000], 18),
    ]:
        chosen = set()
        for cat in CATEGORIES:
            positives = [
                i
                for i in pool
                if any(a["category_id"] == cat and not a["iscrowd"] for a in anns[i])
            ]
            chosen.update(positives[:quota])
        chosen.update(pool[: math.ceil(quota / 2)])
        splits[split] = sorted(chosen)
    d = root / "objects"

    def prepare(arg):
        split, i = arg
        im = imgs[i]
        path = "val2017/" + im["file_name"]
        fetch(COCO + path, d / "images" / split / im["file_name"])
        labels = []
        for a in anns[i]:
            if a["iscrowd"]:
                continue
            x, y, w, h = a["bbox"]
            x1, y1 = max(0, x), max(0, y)
            x2, y2 = min(im["width"], x + w), min(im["height"], y + h)
            if x2 <= x1 or y2 <= y1:
                continue
            labels.append(
                (
                    indices[a["category_id"]],
                    (x1 + x2) / 2 / im["width"],
                    (y1 + y2) / 2 / im["height"],
                    (x2 - x1) / im["width"],
                    (y2 - y1) / im["height"],
                )
            )
        target = d / "labels" / split / (Path(path).stem + ".txt")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("".join(" ".join(map(str, row)) + "\n" for row in labels))

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(prepare, [(s, i) for s, rows in splits.items() for i in rows]))
    (d / "dataset.yaml").write_text(
        "path: "
        + str(d.resolve())
        + "\ntrain: images/train\nval: images/val\ntest: images/test\nnames: "
        + json.dumps([c["name"] for c in cats])
        + "\n"
    )
    (root / "object-split.json").write_text(json.dumps(splits, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("task", choices=["lanes", "objects"])
    parser.add_argument("root", type=Path)
    a = parser.parse_args()
    (lane_dataset if a.task == "lanes" else object_dataset)(a.root)
