"""Local, trusted, rights-reviewed manifests. Images or extracted frames plus optional labels."""

import hashlib
import json
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

from .data import CLASSES, MASKS, SPLITS, WEATHER, H, W, pack


def coco(document, drive, split, license_id):
    categories = {c["id"]: c["name"] for c in document["categories"]}
    images = {
        r["id"]: {
            **r,
            "image": r["file_name"],
            "split": split,
            "drive": drive,
            "license": license_id,
            "objects": [],
        }
        for r in document["images"]
    }
    for item in document["annotations"]:
        x, y, w, h = item["bbox"]
        images[item["image_id"]]["objects"].append(
            {
                "label": categories[item["category_id"]],
                "box": [x, y, x + w, y + h],
                "instance": item.get("segmentation"),
                "track": item.get("track_id"),
            }
        )
    return list(images.values())


def read_manifest(path):
    path = Path(path)
    seen, groups = {}, {}
    for line in path.read_text().splitlines():
        row = json.loads(line)
        split = row["split"]
        if split not in SPLITS or not row["drive"] or not row.get("license"):
            raise ValueError("Missing split, drive or license")
        for field in ("drive", "source_sequence", "original_id"):
            if field in row and groups.setdefault((field, row[field]), split) != split:
                raise ValueError("Group crosses splits")
        source = (path.parent / row["image"]).resolve()
        if not source.is_relative_to(path.parent.resolve()):
            raise ValueError("Image outside dataset")
        image = cv2.imread(str(source))
        if image is None or image.shape[:2] != (row["height"], row["width"]):
            raise ValueError("Corrupt or mismatched image")
        digest = hashlib.sha256(image.tobytes()).hexdigest()
        if digest in seen:
            if seen[digest] != split:
                raise ValueError("Duplicate crosses splits")
            continue
        seen[digest] = split
        for obj in row.get("objects", []):
            l, t, r, b = obj["box"]
            if (
                not (0 <= l < r <= row["width"] and 0 <= t < b <= row["height"])
                or not obj["label"]
            ):
                raise ValueError("Invalid box")
        yield row, image


def report(path):
    counts = Counter()
    sizes = Counter()
    for row, _ in read_manifest(path):
        sizes[row["width"], row["height"]] += 1
        counts.update(o["label"] for o in row.get("objects", []))
    return counts, sizes


def imported(path, split):
    rows = []
    root = Path(path).parent.resolve()
    for row, img in read_manifest(path):
        if row["split"] != split:
            continue
        h, w = img.shape[:2]

        def raster(key, unknown, limit, row=row, h=h, w=w):
            if not row.get(key):
                return np.full((H, W), unknown, np.float32 if unknown < 0 else np.uint8)
            file = (root / row[key]).resolve()
            if not file.is_relative_to(root):
                raise ValueError("Raster outside dataset")
            mat = cv2.imread(str(file), cv2.IMREAD_UNCHANGED)
            if mat is None or mat.shape != (h, w):
                raise ValueError("Invalid mask shape")
            if not np.all(((mat <= limit) & (mat >= 0)) | (mat == unknown)):
                raise ValueError("Invalid target values")
            return cv2.resize(mat, (W, H), interpolation=cv2.INTER_NEAREST)

        mask = raster("semantic", 255, len(MASKS) - 1)
        lane = raster("lane_mask", 255, 2)
        depth = raster("relative_closeness", -1, 1).astype(np.float32)
        if "polylines" in row:
            if row.get("complete_lanes"):
                lane.fill(0)
            for line in row["polylines"]:
                pts = np.array(line["points"], float)
                if len(pts) < 2 or not np.all((pts >= 0) & (pts < [w, h])):
                    raise ValueError("Invalid polyline")
                cv2.polylines(
                    lane,
                    [np.floor(pts * [W / w, H / h]).astype(np.int32)],
                    False,
                    {"left": 1, "right": 2}[line["side"]],
                    2,
                )
        labels = row.get("conditions", {})
        weather = np.array([labels.get(k, -1) for k in WEATHER], np.float32)
        if not np.isin(weather, [-1, 0, 1]).all():
            raise ValueError("Invalid conditions")
        boxes = []
        for obj in row.get("objects", []):
            name = {"passenger vehicle": "car", "pedestrian": "person"}.get(
                obj["label"], obj["label"]
            )
            # Preserve instance identity in the manifest and supervise foreground
            # semantic pixels where the ontology is compatible. Never fill the background.
            if obj.get("instance") and not row.get("semantic"):
                semantic_class = (
                    "vehicle"
                    if name in ("car", "bus", "truck", "motorcycle", "bicycle")
                    else name
                )
                if semantic_class in MASKS:
                    polygons = obj["instance"]
                    if not isinstance(polygons, list):
                        raise ValueError("Decode RLE to a raster before import")
                    for polygon in polygons:
                        points = np.asarray(polygon, dtype=float).reshape(-1, 2)
                        if len(points) < 3 or not np.all(
                            (points >= 0) & (points <= [w, h])
                        ):
                            raise ValueError("Invalid instance polygon")
                        cv2.fillPoly(
                            mask,
                            [np.floor(points * [W / w, H / h]).astype(np.int32)],
                            MASKS.index(semantic_class),
                        )
            if name not in CLASSES:
                continue
            xy = np.array(obj["box"]) * [W / w, H / h, W / w, H / h]
            boxes.append((CLASSES.index(name), *xy, obj.get("track")))
        values = pack(cv2.resize(img, (W, H)), mask, lane, depth, weather, boxes)
        # A sparse line must survive downsampling even beside ignored pixels.
        # Keep background unknown unless every source pixel is explicitly labeled.
        if np.any(lane == 255):
            known = np.where(lane == 255, 0, lane)
            paint = known.reshape(H // 2, 2, W // 2, 2).max(axis=(1, 3))
            values[3][paint > 0] = paint[paint > 0]
        if not row.get("exhaustive_objects", False):
            grid = values[1][0]
            grid[grid == 0] = -1
        rows.append(values)
    if not rows:
        raise ValueError("Empty split")
    return [np.stack(column) for column in zip(*rows)]
