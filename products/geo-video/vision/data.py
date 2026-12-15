"""Deterministic procedural road camera and target encoding. No external assets."""

import hashlib
import json
from pathlib import Path

import cv2
import numpy as np

W, H = 192, 112
CLASSES = (
    "car",
    "truck",
    "bus",
    "person",
    "bicycle",
    "motorcycle",
    "traffic light",
    "stop sign",
)
MASKS = ("background", "road", "vehicle", "person", "vegetation", "crosswalk")
WEATHER = ("day", "night", "overcast", "rain", "snow", "fog", "glare", "low visibility")
VERSION = "roadlab-1"
SPLITS = {
    "train": range(200),
    "validation": range(1000, 1024),
    "test": range(2000, 2024),
    "shift": range(3000, 3024),
}
FRAMES = 5
LAB = Path(__file__).resolve().parents[1] / "lab"


def scene(drive, frame):
    """The drive fixes geometry, illumination, camera and actors. Motion changes per frame."""
    rng = np.random.default_rng(drive + 4978)
    rand = rng.uniform
    pick = lambda a, b: int(rng.integers(a, b))
    shift = drive >= 3000
    night = rand() < 0.23
    cloud = rand() < 0.36
    rain = rand() < 0.23
    snow = rand() < 0.12 and not rain
    fog = rand() < 0.17
    glare = rand() < 0.2
    conditions = [not night, night, cloud, rain, snow, fog, glare, fog or snow or rain]
    horizon = pick(36, 55) if not shift else pick(28, 62)
    cx = pick(78, 115)
    bend = rand(-22, 22) * (1.5 if shift else 1)
    y, x = np.mgrid[:H, :W]
    f = np.clip((y - horizon) / (H - horizon), 0, 1)
    center = cx + bend * f**2 + frame * 0.6
    half = 7 + f * rand(64, 105)
    road = (abs(x - center) < half) & (y > horizon)
    image = np.zeros((H, W, 3), np.uint8)
    image[:] = (
        [197, 196, 194] if cloud else [pick(180, 256), pick(140, 216), pick(100, 170)]
    )
    mask = np.zeros((H, W), np.uint8)
    depth = np.maximum(f, 0.02).astype(np.float32)
    image[horizon:] = [pick(20, 90), pick(90, 156), pick(20, 100)]
    mask[horizon:] = 4
    for _ in range(18):
        px = pick(0, W)
        top = pick(4, horizon)
        color = pick(60, 190)
        cv2.rectangle(
            image, (px, top), (px + pick(4, 25), horizon), (color, color, color), -1
        )
        image[top + 2 : horizon : 4, px : px + 6 : 3] = 45
    image[road] = pick(48, 126)
    mask[road] = 1
    lanes = np.zeros((H, W), np.uint8)
    for side in [-1, 1]:
        stripe = (abs(x - center - side * half * 0.56) < (0.65 + f * 1.6)) & road
        if rand() < 0.28:
            stripe &= (y + frame * 2) % 16 < 10
        lanes[stripe] = 1 if side < 0 else 2
        image[stripe] = [35, 208, 232] if rand() < 0.25 else [220] * 3
    if rand() < 0.23:
        cross = road & (f > 0.38) & (f < 0.55) & (x % 8 < 5)
        image[cross] = 225
        mask[cross] = 5
        lanes[cross] = 0
    objects = []
    offset = rand(-1, 1)
    for j in range(pick(1, 5)):
        k = int(rng.choice(8, p=[0.32, 0.14, 0.10, 0.12, 0.08, 0.07, 0.08, 0.09]))
        base = rand(0.10, 0.82)
        frac = base + 0.009 * frame
        bottom = int(horizon + frac * (H - horizon))
        height = int((8 + frac * 33) * (1.25 if k in (1, 2) else 1))
        px = int(cx + rand(-0.94, 0.94) * (6 + base * 87) + frame * offset)
        width = int(height * [1.48, 1.04, 0.85, 0.38, 0.84, 0.65, 0.46, 0.96][k])
        if k >= 6:
            px = pick(10, W - 10)
            bottom = pick(21, 49)
            height = pick(10, 21)
            width = int(height * (0.44 if k == 6 else 1))
        l = max(0, px - width // 2)
        r = min(W - 1, px + width // 2)
        t = max(0, bottom - height)
        b = min(H - 1, bottom)
        if r - l < 4 or b - t < 6:
            continue
        if any(
            max(0, min(r, q[3]) - max(l, q[1])) * max(0, min(b, q[4]) - max(t, q[2]))
            > 0.18 * min((r - l) * (b - t), (q[3] - q[1]) * (q[4] - q[2]))
            for q in objects
        ):
            continue
        objects.append((k, l, t, r + 1, b + 1, j))
        color = tuple(int(v) for v in rng.integers(35, 235, 3))
        region = np.zeros_like(mask)

        def rect(a, z, c, d, col, region=region):
            cv2.rectangle(image, (a, z), (c, d), col, -1)
            cv2.rectangle(region, (a, z), (c, d), 1, -1)

        mid = (l + r) // 2
        if k < 3:
            rect(l, t + height // 3, r, b - 2, color)
            rect(l + 2, t, r - 2, t + height // 2, color)
            if k != 1:
                rect(l + 3, t + 1, r - 3, t + height // 3, (48, 49, 48))
            for xx in (l + 1, r - 2):
                rect(xx, b - 3, xx + 1, b, (12, 12, 12))
                rect(xx, b - 6, xx + 1, b - 5, (30, 30, 230))
            if k == 2:
                rect(l + 2, t + height // 2, r - 2, t + height // 2 + 2, (10, 183, 215))
        elif k <= 5:
            rect(mid - 1, t, mid + 1, t + 3, (90, 155, 190))
            rect(mid - width // 5, t + 4, mid + width // 5, b - height // 3, color)
            for xx in (l, r):
                cv2.line(image, (mid, b - height // 3), (xx, b), (21, 25, 24), 2)
                cv2.line(region, (mid, b - height // 3), (xx, b), 1, 2)
                if k > 3:
                    rr = max(2, width // 5)
                    for mat, c in [(image, (20, 20, 20)), (region, 1)]:
                        cv2.circle(
                            mat, ((xx + mid) // 2, b - rr), rr, c, 1 if k == 4 else -1
                        )
        elif k == 6:
            rect(l, t, r, b, (18, 18, 18))
            cv2.circle(
                image, (mid, t + height // 4), max(1, width // 3), (0, 0, 255), -1
            )
        else:
            for mat, c in [(image, (15, 15, 212)), (region, 1)]:
                cv2.circle(mat, (mid, (t + b) // 2), width // 2, c, -1)
            image[(t + b) // 2, l + 2 : r - 1] = 220
        lanes[region > 0] = 0
        mask[region > 0] = 3 if k == 3 else 2 if k < 6 else 0
        depth[region > 0] = frac
    rng = np.random.default_rng(8192 + drive * 20 + frame)
    if night:
        image = (image * 0.32).astype(np.uint8)
    if fog:
        image = cv2.addWeighted(image, 0.48, np.full_like(image, 157), 0.52, 0)
    if rain or snow:
        for sx, sy in rng.integers([0, 0], [W, H], (130, 2)):
            cv2.line(
                image,
                (sx, sy),
                (sx + (2 if rain else 0), sy + (4 if rain else 1)),
                (205, 205, 205),
            )
    if glare:
        cv2.circle(image, (int(cx), 24), 17, (255, 255, 255), -1)
    if shift:
        image = cv2.GaussianBlur(image, (5, 5), 1.3)
    image = np.clip(
        image.astype(float) + rng.normal(0, 5 if not shift else 13, image.shape), 0, 255
    ).astype(np.uint8)
    return image, mask, lanes, depth, np.array(conditions, np.float32), objects


def pack(image, mask, lanes, depth, weather, boxes):
    target = np.zeros((H // 8, W // 8, 6), np.float32)
    for k, l, t, r, b, _ in boxes:
        u, v = (l + r) / 16, (t + b) / 16
        target[int(v), int(u)] = [1, k, u % 1, v % 1, (r - l) / W, (b - t) / H]
    # Preserve narrow markings when reducing the dense grid.
    lane = lanes.reshape(H // 2, 2, W // 2, 2).max(axis=(1, 3))
    return (
        image.transpose(2, 0, 1),
        target.transpose(2, 0, 1),
        mask[::2, ::2],
        lane,
        depth[::2, ::2],
        weather,
    )


def cache(split):
    directory = LAB / VERSION
    directory.mkdir(parents=True, exist_ok=True)
    file = directory / (split + ".npz")
    source = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    meta = file.with_suffix(".json")
    if meta.exists() and file.exists():
        record = json.loads(meta.read_text())
        if (
            record["generator"] == source
            and record["sha256"]
            == hashlib.file_digest(file.open("rb"), "sha256").hexdigest()
        ):
            with np.load(file, allow_pickle=False) as data:
                return [data[k] for k in data.files]
    rows = []
    counts = np.zeros(len(CLASSES), int)
    for drive in SPLITS[split]:
        for frame in range(FRAMES):
            sample = scene(drive, frame)
            for k, *_ in sample[-1]:
                counts[k] += 1
            rows.append(pack(*sample))
    arrays = [np.stack(col) for col in zip(*rows)]
    np.savez(file, *arrays)
    meta.write_text(
        json.dumps(
            {
                "split": split,
                "drives": list(SPLITS[split]),
                "images": len(rows),
                "shape": [W, H],
                "classes": dict(zip(CLASSES, counts.tolist())),
                "generator": source,
                "sha256": hashlib.file_digest(file.open("rb"), "sha256").hexdigest(),
            },
            indent=2,
        )
    )
    return arrays
