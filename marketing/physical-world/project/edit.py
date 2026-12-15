"""Nonlinear edit at 24 fps. All numbers in the timeline are presentation seconds."""

import json
import sys
import os
import concurrent.futures as cf
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import cv2 as cv
import numpy as np

C = Path(os.environ["CACHE"])
F = C / "frames"
out = C / ("draft" if "draft" in sys.argv else "edit")
out.mkdir(exist_ok=True)
cv.setNumThreads(1)
fps = 24
W, H = 1920, 1080
white = (247, 249, 251)
ice = (135, 228, 244)
amber = (231, 181, 121)
tracks = list(
    map(json.loads, (C / "geo/observations.ndjson").read_text().splitlines())
)[1:]


def smooth(x):
    x = max(0, min(1, x))
    return x * x * (3 - 2 * x)


def ease(t, a, b, sec=0.45):
    return smooth((t - a) / sec) * smooth((b - t) / sec)


@lru_cache(160)
def font(size, weight=0):
    return ImageFont.truetype(
        "/System/Library/Fonts/HelveticaNeue.ttc", size, index=weight
    )


def text(d, x, y, s, size, color=white, weight=0, tracking=0, center=False):
    f = font(size, weight)
    if center:
        x -= (d.textlength(s, font=f) + tracking * (len(s) - 1)) / 2
    if tracking:
        for a in s:
            d.text((x, y), a, font=f, fill=color, anchor="ls")
            x += d.textlength(a, font=f) + tracking
    else:
        d.text((x, y), s, font=f, fill=color, anchor="ls")


def mark(d, x, y, w):
    d.rounded_rectangle(
        (x, y, x + w, y + w), w * 0.23, fill=(24, 34, 48), outline=(54, 65, 79), width=2
    )
    for j in [-1, 0, 1]:
        v = y + w * (0.5 + j * 0.168)
        d.polygon(
            [
                (x + w * 0.25, v + w * 0.07),
                (x + w * 0.75, v - w * 0.15),
                (x + w * 0.75, v - w * 0.07),
                (x + w * 0.25, v + w * 0.15),
            ],
            fill=amber,
        )


def plate(img, draw, opacity=1, rect=(0, 0, W, H)):
    x, y, w, h = rect
    patch = img[y : y + h, x : x + w]
    canvas = Image.fromarray(cv.cvtColor(patch, cv.COLOR_BGR2RGB))
    draw(ImageDraw.Draw(canvas))
    cv.addWeighted(
        patch,
        1 - opacity,
        cv.cvtColor(np.asarray(canvas), cv.COLOR_RGB2BGR),
        opacity,
        0,
        patch,
    )


def read(p, i):
    a = cv.imread(
        str(C / f"turn19-{i}.jpg" if p == "d" and 624 <= i < 768 else F / f"{p}{i}.jpg")
    )
    if a is None or a.shape != (1080, 1920, 3):
        raise ValueError((p, i, None if a is None else a.shape))
    return a


def mix(a, b, w):
    return cv.addWeighted(a, 1 - w, b, w, 0)


def grade_lut(strength):
    x = np.linspace(0, 1, 256)
    y = x + strength * (x - 0.5) * x * (1 - x)
    return np.clip(
        np.stack(
            [
                y + 0.039 * (1 - x) - 0.031 * x,
                y + 0.014 * (1 - x),
                y - 0.013 + 0.04 * x,
            ],
            1,
        )
        * 255,
        0,
        255,
    ).astype("uint8")[None]


lut = grade_lut(0.59)
neutral = grade_lut(0.17)
# Edge falloff and subtle graduated ND to make the lower third legible.
y, x = np.mgrid[-1:1:1080j, -1:1:1920j].astype("f")
falloff = np.clip(1.03 - 0.108 * x * x - 0.091 * y * y, 0, 1)
shade = np.clip(
    1.1 - 0.83 * np.exp(-((y - 0.74) ** 2 / 0.17 + (x + 0.78) ** 2 / 0.68)), 0, 1
)
wedge = x * 0.5 + y * 0.12


def wipe(a, b, t):
    q = np.clip((t * 1.65 - 0.83 - wedge) * 3 + 0.5, 0, 1)
    return cv.blendLinear(a, b, 1 - q, q)


def scale(a, k):
    return cv.warpAffine(a, cv.getRotationMatrix2D((960, 540), 0, k), (W, H))


def depth(i, a):
    t = i / 24
    k = i - i % 4
    f = (i - k) / 4
    dep = np.load(F / f"z{k}.npy") * (1 - f) + f * np.load(F / f"z{k+4}.npy")
    v = np.uint8(np.clip((np.log(dep.clip(0.15, 6)) + 0.95) * 103, 0, 255))
    pal = np.uint8(
        [
            np.interp(range(256), [0, 65, 156, 255], c)
            for c in [[110, 209, 166, 61], [205, 186, 94, 33], [255, 81, 27, 11]]
        ]
    ).T
    col = cv.resize(pal[v], (W, H), interpolation=cv.INTER_CUBIC)
    col = mix(col, a, 0.26)
    return wipe(a, col, ease(t, 46.65, 50.97, 1.32))


def tracking(i, a):
    obs = tracks[i - 1872]
    t = i / 24
    layer = a.copy()
    for side in obs["boundaries"]:
        cv.polylines(
            layer, [np.int32(side["points"])], False, (212, 197, 70), 4, cv.LINE_AA
        )
    for d in obs["detections"]:
        if d["track"] != 1 or d["label"] != "car":
            continue
        x1, y1, x2, y2 = d["box"]
        cl = (241, 233, 110)
        for X, sx in [(x1, 1), (x2, -1)]:
            for Y, sy in [(y1, 1), (y2, -1)]:
                cv.polylines(
                    layer,
                    [np.int32([[X + sx * 21, Y], [X, Y], [X, Y + sy * 21]])],
                    False,
                    cl,
                    4,
                    cv.LINE_AA,
                )
        cv.rectangle(layer, (x1, y1 - 39), (x1 + 146, y1 - 5), (37, 26, 14), -1)
        cv.putText(
            layer,
            "CAR   /   01",
            (x1 + 10, y1 - 15),
            cv.FONT_HERSHEY_SIMPLEX,
            0.63,
            cl,
            1,
            cv.LINE_AA,
        )
    return mix(a, layer, ease(t, 78.9, 85.95, 0.62))


def logo(a, t, poster=False):
    k = smooth((t - 114.9) / 1.25)
    s = smooth((t - 115.36) / 0.83)
    if not poster:
        a = mix(a, np.full_like(a, (28, 19, 12)), 0.88 * k)

    def draw(d):
        j = round(14 * (1 - s))
        mark(d, 323, 81 + j, 137)
        text(d, 497, 203 + j, "SHERP-", 138, white, 1, -3)
        text(d, 997, 203 + j, "AI", 138, amber, 1, -3)

    plate(a, draw, s, (235, 335, 1450, 310))

    def line(d):
        text(d, 800, 66, "INTELLIGENCE FOR THE PHYSICAL WORLD", 30, white, 10, 6, True)

    plate(a, line, smooth((t - 115.95) / 1.1), (160, 597, 1600, 105))
    return a


labels = [
    (9.45, 14.55, "SHERP-AI     /     EXPLORE MAP", "Ann Arbor, Michigan"),
    (21.72, 25.98, "DRIVING SIMULATION     /     ANN ARBOR", "Driving World"),
    (26.35, 31.4, "OFFLINE ROUTE     /     1.27 KM", "Munger to Hadley"),
    (46.95, 50.86, "DEPTH ANYTHING 3     /     RELATIVE DEPTH", "Driver perspective"),
    (51.21, 54.92, "DRIVING SIMULATION", "Simulated perception"),
    (64.05, 68.95, "TRAFFIC GEOAI     /     ILLUSTRATIVE FLOW", "The street network"),
    (69.46, 77.8, "CV SCAN     /     USDA NAIP 2024", "Building candidates"),
    (78.32, 85.9, "GEOVIDEO PREVIEW     /     SIMULATED DASHCAM", "Vehicle tracking"),
    (
        86.19,
        91.94,
        "EMISSION MAPS     /     CLIMATE TRACE 2024",
        "Michigan emissions estimates",
    ),
    (92.14, 98.96, "THERMALPREDICT AI     /     ANN ARBOR", "Predicted heat intensity"),
    (99.13, 105.99, "REAL ESTATE     /     SIMULATED TOUR", "Property explorer"),
    (106.13, 111.96, "GEODATA ENGINE     /     FHWA 2025", "Bridge inventory"),
]


def label(a, t, top, bottom, beg, end):
    v = ease(t, beg, end, 0.43)

    def draw(d):
        u = round((1 - v) * 18)
        d.line((96, 83 + u, 96 + round(v * 57), 83 + u), fill=amber, width=4)
        text(d, 176, 91 + u, top, 24, white, 10, 3)
        text(
            d,
            92,
            181 + u,
            bottom,
            74 if bottom == "Driving World" else 62,
            white,
            10,
            -1,
        )

    plate(a, draw, v, (0, 725, 1380, 233))


def badges(a, t, i):
    if 32 <= t < 45:
        data = json.loads((F / f"d{i}.json").read_text())

        def draw(d):
            text(d, 95, 82, "LEAD VEHICLE STOP    /    SIMULATION", 21, amber, 10, 2)
            text(d, 94, 169, f"{data['speed']*3.6:.0f}", 64, white, 10)
            text(d, 195, 167, "km/h", 30)
            text(d, 343, 169, f"{data['gap']:.1f}", 64, white, 10)
            text(d, 483, 167, "m", 30)
            text(d, 97, 238, "Speed", 24, white, 10)
            text(d, 346, 238, "Center distance", 24, white, 10)
            d.line((99, 199, 558, 199), fill=(97, 115, 125), width=3)
            d.line((99, 199, 99 + int(459 * data["gap"] / 30), 199), fill=ice, width=4)

        plate(a, draw, ease(t, 32.15, 44.85), (0, 698, 940, 260))
    if 106 < t < 112:

        def draw(d):
            d.rounded_rectangle((12, 3, 945, 188), 18, (13, 22, 32))
            for j, (n, caption) in enumerate(
                [("96", "CSV rows"), ("5", "duplicates"), ("91", "clean records")]
            ):
                if t < 106.25 + j * 1.36:
                    continue
                k = 0.3 + 0.7 * smooth((t - 106.25 - j * 1.36) * 1.95)
                xx = 68 + j * 295
                text(d, xx, 99, n, 67, tuple(round(c * k) for c in ice), 10)
                text(d, xx, 145, caption, 29, tuple(round(c * k) for c in white))
                if j:
                    d.line((xx - 76, 88, xx - 30, 88), fill=amber, width=2)

        plate(a, draw, ease(t, 106.2, 111.96), (44, 46, 1010, 198))
    if 93.3 < t < 99:
        r = ease(t, 93.3, 98.9)

        def draw(d):
            d.rounded_rectangle((3, 6, 492, 116), 16, (21, 28, 38))
            text(d, 29, 51, "Relative intensity", 26, white, 10)
            text(d, 29, 93, "Low", 23)
            text(d, 417, 93, "High", 23)
            for j, col in enumerate(
                cv.applyColorMap(np.arange(256, dtype=np.uint8), cv.COLORMAP_INFERNO)[
                    :, 0, ::-1
                ]
            ):
                d.line((114 + j, 75, 114 + j, 92), fill=tuple(map(int, col)))

        plate(a, draw, r, (1324, 80, 510, 130))


def montage(i):
    t = i / 24
    a = read("g", int(64 * 24 + (t - 112) * 15))
    if t < 115.7:
        for j, (p, start) in enumerate(
            [
                ("e", 100),
                ("g", 74),
                ("d", 24),
                ("m", 87),
                ("g", 95),
                ("m", 15),
                ("g", 108),
            ]
        ):
            k = ease(t, 112 + j * 0.085, 115.58 - j * 0.04, 0.56)
            if k <= 0:
                continue
            width = [234, 245, 477, 245, 236, 235, 248][j]
            x1 = sum([234, 245, 477, 245, 236, 235, 248][:j])
            x2 = x1 + int(k * width)
            clip = read(p, int(start * 24 + (t - 112) * 11))
            left = 960 - width // 2
            a[:, x1:x2] = clip[:, left : left + x2 - x1]
    return a


def frame(i):
    t = i / 24
    if i < 158:
        a = read("o", i)
    elif i < 180:
        a = mix(read("o", i), read("g", i), smooth((i - 158) / 22))
    elif t < 9:
        a = read("g", i)
    elif t < 10.5:
        a = wipe(read("g", i), read("m", i), smooth((t - 9) / 1.45))
    elif t < 18:
        a = read("m", i)
    elif t < 19:
        a = mix(read("m", i), read("d", i), smooth(t - 18))
    elif t < 63:
        a = read("d", i)
        if 46.65 < t < 50.98:
            a = depth(i, a)
    elif t < 64:
        a = mix(read("d", i), read("g", i), smooth(t - 63))
    elif t < 78:
        a = read("g", i)
    elif t < 86:
        a = tracking(i, read("d", i))
    elif t < 92:
        a = read("m", i)
    elif t < 99:
        a = read("g", i)
    elif t < 106:
        a = read("e", i)
    elif t < 112:
        a = read("g", i)
    else:
        a = montage(i)
    for cut in [26, 32, 45, 51, 55, 58, 69, 78, 86, 92, 99, 103, 106, 112]:
        if abs(t - cut) < 0.20:
            z = 1 - smooth(abs(t - cut) / 0.20)
            a = scale(a, 1 + 0.047 * z)
            a = mix(a, cv.GaussianBlur(a, (23, 23), 6), 0.52 * z)
    a = cv.LUT(a, lut if 18 < t < 63 or 78 < t < 86 or 99 < t < 106 else neutral)
    active = next((v for v in labels if v[0] < t < v[1]), None)
    fade = (
        ease(t, 32.15, 44.85) if 32 < t < 45 else ease(t, *active[:2]) if active else 0
    )
    gain = falloff * (1 - fade + fade * shade)
    a = cv.multiply(a, cv.merge([gain] * 3), dtype=cv.CV_8U)
    if active:
        label(a, t, *active[2:], *active[:2])
    badges(a, t, i)
    if 7.65 < t < 16.5 or 60.5 < t < 68.9:
        plate(
            a,
            lambda d: text(
                d,
                34,
                39,
                "© OpenStreetMap contributors   ·   OpenFreeMap   ·   OpenMapTiles",
                22,
                white,
                10,
            ),
            ease(t, 7.65, 16.5) if t < 17 else ease(t, 60.5, 68.9),
            (46, 987, 930, 66),
        )
    if t >= 114.9:
        a = logo(a, t)
    if t < 0.62 or t > 119.52:
        a = cv.convertScaleAbs(a, alpha=smooth(t / 0.62) * smooth((120 - t) / 0.48))
    return a


def render(i):
    path = out / f"{i:04}.jpg"
    if "resume" in sys.argv and path.exists():
        return
    a = frame(i)
    if "draft" in sys.argv:
        a = cv.resize(a, (640, 360), interpolation=cv.INTER_AREA)
    assert cv.imwrite(str(path), a, [1, 97])


if __name__ == "__main__":
    with cf.ThreadPoolExecutor(max_workers=4) as pool:
        for i, _ in enumerate(
            pool.map(render, range(0, 2880, 24 if "draft" in sys.argv else 1))
        ):
            if i % 120 == 0:
                print(i, flush=True)
