"""Georeferenced compositing passes, always at delivery resolution."""

import os
import json
import sqlite3
import math
import sys
from pathlib import Path
import cv2 as cv
import numpy as np

C = Path(os.environ["CACHE"])
F = C / "frames"


def read(f):
    return cv.imread(str(C / f))


def load(f):
    return json.loads((C / f).read_text())


def step(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def projection(cx, cy, span, angle, tilt):
    a = math.radians(angle)
    si, co = math.sin(a), math.cos(a)
    corner = np.float32(
        [
            [-1 - tilt, -0.5625 - tilt],
            [1 + tilt, -0.5625 - tilt],
            [1 - tilt, 0.5625],
            [-1 + tilt, 0.5625],
        ]
    )
    src = np.float32((corner @ np.array([[co, si], [-si, co]])) * span / 2 + [cx, cy])
    return cv.getPerspectiveTransform(
        src, np.float32([[0, 0], [1920, 0], [1920, 1080], [0, 1080]])
    )


def warp(img, cx, cy, span, angle, tilt):
    m = projection(cx, cy, span, angle, tilt)
    return cv.warpPerspective(
        img, m, (1920, 1080), flags=cv.INTER_LINEAR, borderMode=cv.BORDER_REFLECT_101
    )


def xy(points):
    return (np.array(points) - [-83.767, 42.294]) * [3072 / 0.046, -3072 / 0.034]


def route_camera(s):
    """Use this same projection for the raster and the moving route marks."""
    if s < 20:
        k = (s - 6.6) / 3.9
        return 1536 + 225 * k, 1490 + 81 * k, 2560 - 1010 * k, 7 - 16 * k, 0.05
    k = (s - 63) / 7
    return (
        2140 - 480 * k,
        1610 + 48 * k,
        735 + 1440 * step(k),
        -12 + 21 * k,
        0.08 + 0.07 * k,
    )


def roadwork():
    R = Path(os.environ["ROOT"])
    db = sqlite3.connect(
        f"file:{R}/apps/web/map-data/ann-arbor.mbtiles?mode=ro", uri=True
    )
    lanes = []
    base = np.full((3500, 3500, 3), (31, 21, 13), np.uint8)
    rng = np.random.default_rng(815)
    for (raw,) in db.execute("select feature from objects where drive=1 order by id"):
        feat = json.loads(raw)
        kind = feat["properties"]["subclass"]
        pts = feat["geometry"]["coordinates"]
        if feat["geometry"]["type"] != "LineString":
            continue
        major = kind in ("secondary", "tertiary", "primary", "trunk", "motorway")
        city = (np.array(pts) - [-83.875, 42.375]) * [3500 / 0.27, -3500 / 0.2]
        cv.polylines(
            base,
            [np.int32(city)],
            False,
            (118, 91, 56) if major else (66, 48, 31),
            3 if major else 1,
            cv.LINE_AA,
        )
        p = xy(pts)
        if np.any(p.max(0) < 0) or np.any(p.min(0) > 3072) or kind == "service":
            continue
        length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        if length[-1] < 25:
            continue
        lanes.append((p, length, major, rng.uniform(), rng.uniform(19, 55)))
    return base, lanes


def field():
    R = Path(os.environ["ROOT"])
    base, lanes = roadwork()
    aerial = cv.imread(str(R / "apps/web/public/realworld/ann-arbor-naip-2024.webp"))
    route = xy(load("journey.json")[0]["points"])
    plates = [np.int32(p) for p, lengths, major, *_ in lanes if major]
    ink = np.zeros_like(aerial)
    cv.polylines(ink, plates, False, (132, 94, 20), 2, cv.LINE_AA)
    cv.polylines(ink, [np.int32(route)], False, (240, 206, 49), 6, cv.LINE_AA)
    haze = cv.GaussianBlur(ink, (0, 0), 6)
    ink = cv.addWeighted(ink, 0.88, haze, 1.7, 0)
    bp = np.int32(
        (np.array(load("bridges.json")["coordinates"]) - [-83.875, 42.375])
        * [3500 / 0.27, -3500 / 0.2]
    )
    bp = bp[np.argsort(bp[:, 0])]

    def dash(p, length, dist):
        idx = min(len(p) - 1, np.searchsorted(length, dist, side="right"))
        a, b = p[idx - 1], p[idx]
        return tuple(
            np.int32(
                a
                + (b - a)
                * (dist - length[idx - 1])
                / max(0.01, length[idx] - length[idx - 1])
            )
        )

    def atlas(s):
        if s > 105:
            k = (s - 106) / 6
            aa = base.copy()
            for j, (x, y) in enumerate(bp):
                r = step((k * 1.65 - 0.20 - j / 120) * 12)
                if r > 0:
                    cv.line(
                        aa,
                        (x, y),
                        (x, y - int(88 * (1 - r))),
                        (174, 140, 71),
                        2,
                        cv.LINE_AA,
                    )
                    cv.circle(aa, (x, y), int(13 * r), (251, 213, 84), 2, cv.LINE_AA)
                    cv.circle(aa, (x, y), int(7 * r), (210, 233, 250), -1, cv.LINE_AA)
            return warp(
                aa,
                1640 + k * 120,
                1690 + k * 52,
                3140 - 420 * k,
                -4 + 9 * k,
                0.1 - 0.08 * k,
            )
        first = s < 20
        k = (s - 6.6) / 3.9 if first else (s - 63) / 7
        strength = step((k - 0.07) * 2.5)
        plate = cv.addWeighted(aerial, 0.82 - strength * 0.33, ink, strength, 5)
        if not first:
            for p, lengths, major, start, speed in lanes:
                if not major and start < 0.78:
                    continue
                t = (
                    start + lengths[-1] ** 0.5 * 0.03 + k * 7 * speed / lengths[-1]
                ) % 1
                pt = dash(p, lengths, t * lengths[-1])
                tail = dash(p, lengths, max(0, t * lengths[-1] - 9))
                cv.line(
                    plate,
                    tail,
                    pt,
                    (238, 175, 50) if start < 0.69 else (64, 158, 243),
                    2,
                    cv.LINE_AA,
                )
                cv.circle(plate, pt, 2, (231, 251, 255), -1, cv.LINE_AA)
        return warp(plate, *route_camera(s))

    return atlas


def scan_camera(s):
    if s >= 90:
        u = (s - 92) / 7
        return 477 + 60 * u, 541 - 61 * u, 700 + 110 * u, -6 + 10 * u, 0.04
    u = (s - 69) / 9
    return 520 - 40 * u, 380 + 212 * u, 808 - 185 * u, 4 - 12 * u, 0.045


def vision():
    tile = read("tile.png")
    heat = read("heat.png")
    outline = np.zeros_like(tile)
    detected = tile.copy()
    for item in load("cv.json")["detections"]:
        if item["confidence"] < 0.6 or not item.get("polygon"):
            continue
        poly = np.int32(item["polygon"])
        cv.fillPoly(detected, [poly], (195, 152, 25))
        cv.polylines(outline, [poly], True, (173, 164, 60), 1, cv.LINE_AA)
    detected = cv.add(cv.addWeighted(tile, 0.61, detected, 0.39, 0), outline)
    x = np.arange(1024)

    def scan(s):
        thermal = s >= 90
        u = (s - 92) / 7 if thermal else (s - 69) / 9
        w = (step((u - 0.12) * 1.62) * 1160 - 70 - x)[None, :, None]
        mask = np.float32(step((w + 20) / 40))
        plate = np.uint8(
            np.clip(
                tile * (1 - mask)
                + (heat if thermal else detected) * mask
                + np.exp(-w * w / 26) * [90, 125, 75],
                0,
                255,
            )
        )
        return warp(plate, *scan_camera(s))

    return scan


if __name__ == "__main__":
    cv.setNumThreads(3)
    fn = field() if sys.argv[1] == "field" else vision()
    for a, b in (
        [(158, 253), (1512, 1656), (2544, 2690)]
        if sys.argv[1] == "field"
        else [(1656, 1872), (2208, 2376)]
    ):
        for i in range(a, b, 24 if "draft" in sys.argv else 1):
            cv.imwrite(str(F / f"g{i}.jpg"), fn(i / 24), [1, 97])
