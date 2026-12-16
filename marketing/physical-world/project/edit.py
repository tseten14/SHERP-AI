"""Nonlinear edit at 24 fps. All numbers in the timeline are presentation seconds."""

import atlas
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


lut = grade_lut(0.68)
neutral = grade_lut(0.17)
# Edge falloff and subtle graduated ND to make the lower third legible.
y, x = np.mgrid[-1:1:1080j, -1:1:1920j].astype("f")
falloff = np.clip(1.03 - 0.108 * x * x - 0.091 * y * y, 0, 1)
# A graduated corner keeps lettering legible without a black spot over the street.
shade = 1 - 0.84 * np.clip((0.37 - x) / 1.2, 0, 1) * np.clip((y + 0.24) / 0.70, 0, 1)
corner = np.clip((0.25 - x) / 1.12, 0, 1) * np.clip((-y - 0.28) / 0.50, 0, 1)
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
        cl = (103, 175, 255)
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
        # Anchor the label outside the bounding box so the brake lights stay visible.
        ax, ay = x2 + 98, y1 - 96
        cv.polylines(
            layer,
            [np.int32([[x2 + 7, y1 - 7], [ax, ay], [ax + 32, ay]])],
            False,
            cl,
            3,
            cv.LINE_AA,
        )
        cv.rectangle(layer, (ax + 32, ay - 27), (ax + 221, ay + 27), (37, 26, 14), -1)
        cv.putText(
            layer,
            "CAR   /   01",
            (ax + 54, ay + 9),
            cv.FONT_HERSHEY_SIMPLEX,
            0.86,
            cl,
            2,
            cv.LINE_AA,
        )
    return mix(a, layer, ease(t, 78.9, 85.95, 0.62))


def logo(a, t, poster=False):
    k = smooth((t - 114.9) / 1.25)
    s = smooth((t - 115.36) / 0.83)
    if not poster:
        a = mix(a, np.full_like(a, (28, 19, 12)), 0.82 * k)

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
    (9.88, 15.35, "EXPLORE     /     MICHIGAN", "Ann Arbor"),
    (20.8, 25.82, "SHERP-AI     /     SIMULATION", "Driving World"),
    (26.5, 31.32, "OFFLINE ROUTE     /     1.27 KM", "Munger to Hadley"),
    (47.05, 50.82, "DRIVER VIEW    /    DEPTH ANYTHING 3", "Relative depth"),
    (51.45, 54.92, "DRIVING WORLD", "Simulated perception"),
    (64.3, 68.94, "TRAFFIC GEOAI    /    ILLUSTRATIVE FLOW", "The street network"),
    (71.38, 77.78, "CV SCAN    /    USDA NAIP 2024", "Building candidates"),
    (78.65, 85.78, "GEOVIDEO PREVIEW    /    SIMULATED DASHCAM", "Vehicle tracking"),
    (86.2, 91.92, "MICHIGAN    /    CLIMATE TRACE 2024", "Estimated emissions"),
    (93.15, 98.96, "THERMALPREDICT AI    /    ANN ARBOR", "Predicted heat intensity"),
    (99.45, 105.97, "REAL ESTATE    /    SIMULATED TOUR", "Property explorer"),
    (106.15, 111.95, "GEODATA ENGINE    /    FHWA 2025", "Bridge inventory"),
]


def label(a, t, top, bottom, beg, end):
    # The line leads the motion. Hold the title still during the read.
    v = ease(t, beg, end, 0.48)
    r = ease(t, beg + 0.12, end, 0.52)

    def draw(d):
        u = round((1 - r) * 24)
        text(d, 100, 63, top, 25, amber, 10, 2)
        text(d, 96, 156 + u, bottom, 82 if t < 26 else 73, white, 10, -2)
        d.line((100, 195, 100 + round(94 * v), 195), fill=amber, width=5)

    plate(a, draw, r, (0, 115 if 64 < t < 69 else 662, 1272, 208))


@lru_cache(1)
def route():
    points = atlas.xy(atlas.load("journey.json")[0]["points"])
    distances = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
    return np.float32(points), distances / distances[-1]


def trace(a, t):
    # These are map coordinates projected with the exact camera used for the plate.
    path, u = route()
    p = cv.perspectiveTransform(path[None], atlas.projection(*atlas.route_camera(t)))[0]
    intro = t < 20
    f = smooth((t - 7.05) / 1.74) if intro else smooth((t - 63.48) / 2.96)
    j = min(len(u) - 1, np.searchsorted(u, f, side="right"))
    tip = p[j - 1] + (p[j] - p[j - 1]) * (f - u[j - 1]) / max(1e-6, u[j] - u[j - 1])
    poly = np.rint(np.vstack((p[:j], tip)) * 16).astype(np.int32)
    layer = a.copy()
    for color, width in [
        ((92, 44, 10), 17),
        ((252, 157, 31), 13),
        ((255, 226, 125), 5),
    ]:
        cv.polylines(layer, [poly], False, color, width, cv.LINE_AA, 4)
    for idx, pt in enumerate([poly[0], poly[-1]]):
        for r, col in [
            (19, (61, 40, 18)),
            (16, (255, 250, 241)),
            (10, (255, 154, 24) if not idx else (51, 153, 244)),
        ]:
            cv.circle(layer, tuple(pt), r * 16, col, -1, cv.LINE_AA, 4)
    fade = ease(t, 6.98, 9.47, 0.25) if intro else ease(t, 63.35, 68.98, 0.38)
    return mix(a, layer, fade)


def origin(a, t):
    # Invert the orthographic texture lookup in orbit.cjs at the trip origin.
    k = t / 7.25
    far = 1 - smooth(k)
    lat, dl, look = np.radians([42.27426, 27 * far - 0.00316, 42.277 - 22 * far])
    radius = 0.59 + 0.055 * t + k**4 * 3.7 + k**14 * 22
    x = round(960 + 1080 * (0.28 * far + radius * np.cos(lat) * np.sin(dl)))
    y = round(
        540
        + 1080
        * (
            0.23 * far
            - radius
            * (np.sin(lat) * np.cos(look) - np.cos(lat) * np.cos(dl) * np.sin(look))
        )
    )
    k = (t - 1.15) % 1.57 / 1.57
    v = ease(t, 1.15, 6.32, 0.56)
    layer = a.copy()
    cv.circle(layer, (x, y), round(18 + 80 * k), (255, 221, 135), 3, cv.LINE_AA)
    a = mix(a, layer, v * (1 - k) ** 1.5)
    layer = a.copy()
    for r, col in [(17, (69, 38, 17)), (14, (255, 248, 235)), (9, (255, 155, 24))]:
        cv.circle(layer, (x, y), r, col, -1, cv.LINE_AA)
    return mix(a, layer, v)


def badges(a, t, i):
    if 32 <= t < 45:
        data = json.loads((F / f"d{i}.json").read_text())

        def draw(d):
            # Both positions refer to the vehicle centres. The far tick is 30 m.
            blue, orange = (104, 205, 255), (255, 161, 87)
            end = 106 + round(495 * data["gap"] / 30)
            text(d, 100, 42, "DRIVING SIMULATION", 23, amber, 10, 3)
            text(d, 96, 138, f"{data['speed']*3.6:.0f}", 76, white, 10)
            text(d, 196 if data["speed"] * 3.6 >= 9.5 else 151, 137, "km/h", 32, white)
            text(d, 350, 138, f"{data['gap']:.1f}", 76, white, 10)
            text(d, 510 if data["gap"] >= 9.95 else 468, 137, "m", 35, white)
            d.line((106, 184, 601, 184), fill=(119, 131, 146), width=3)
            for x in range(106, 602, 99):
                d.line((x, 175, x, 193), fill=(149, 166, 178), width=2)
            d.line((106, 184, end, 184), fill=blue, width=5)
            for x, color in [(106, blue), (end, orange)]:
                d.ellipse((x - 13, 171, x + 13, 197), color, outline=white, width=3)
            text(d, 100, 245, "Speed", 31)
            text(d, 352, 245, "Center distance", 31)

        plate(a, draw, ease(t, 32.15, 44.75), (0, 602, 690, 270))
    if 106 < t < 112:

        def draw(d):
            for j, (n, caption) in enumerate(
                [("96", "Rows"), ("5", "Duplicates"), ("91", "Unique records")]
            ):
                v = smooth((t - 106.22 - j * 1.61) * 2.25)
                if v == 0:
                    continue
                x = 97 + 283 * j
                delta = round(21 * (1 - v))
                text(
                    d,
                    x,
                    124 + delta,
                    n,
                    91,
                    tuple(round(c * v) for c in (ice if j == 2 else white)),
                    10,
                )
                text(
                    d,
                    x + 3,
                    176 + delta,
                    caption,
                    32,
                    tuple(round(c * v) for c in white),
                )
                if j:
                    text(
                        d,
                        x - 121,
                        114 + delta,
                        "−" if j == 1 else "=",
                        62,
                        tuple(round(c * v) for c in amber),
                    )

        plate(a, draw, ease(t, 106.18, 111.9), (0, 42, 1010, 216))
    if 93.3 < t < 99:
        r = ease(t, 93.3, 98.9)

        def draw(d):
            d.rounded_rectangle((3, 6, 492, 116), 16, (21, 28, 38))
            text(d, 29, 51, "Relative intensity", 26, white, 10)
            text(d, 29, 93, "Low", 23)
            text(d, 417, 93, "High", 23)
            for j, col in enumerate(
                cv.applyColorMap(
                    np.arange(256, dtype=np.uint8), cv.COLORMAP_INFERNO
                ).reshape(-1, 3)[:, ::-1]
            ):
                d.line((114 + j, 75, 114 + j, 92), fill=tuple(map(int, col)))

        plate(a, draw, r, (1324, 80, 510, 130))


@lru_cache(1)
def buildings():
    return [
        np.float32(item["polygon"])
        for item in atlas.load("cv.json")["detections"]
        if item["confidence"] >= 0.6 and item.get("polygon")
    ]


def boundaries(a, t):
    # Reproject the same proposals onto both scans. Draw behind the first
    # scan edge, then retain the outlines as a geographic reference for heat.
    thermal = t >= 92
    u = (t - 92) / 7 if thermal else (t - 69) / 9
    edge = atlas.step((u - 0.12) * 1.62) * 1160 - 70
    matrix = atlas.projection(*atlas.scan_camera(t))
    lines = []
    for pts in buildings():
        if not thermal and np.max(pts[:, 0]) > edge:
            continue
        points = cv.perspectiveTransform(pts[None], matrix)[0]
        lines.append(np.rint(points * 16).astype(np.int32))
    layer = a.copy()
    cv.polylines(layer, lines, True, (53, 24, 10), 5, cv.LINE_AA, 4)
    cv.polylines(
        layer,
        lines,
        True,
        (255, 250, 238) if thermal else (255, 249, 159),
        2,
        cv.LINE_AA,
        4,
    )
    return mix(
        a,
        layer,
        (
            0.58 * ease(t, 92.16, 98.99, 0.72)
            if thermal
            else 0.82 * ease(t, 69.2, 77.99)
        ),
    )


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
            if x1 and x2 - x1 > 3:
                a[:, x1 : x1 + 3] = (29, 20, 14)
    return a


def frame(i):
    t = i / 24
    if i < 158:
        a = origin(read("o", i), t)
    elif i < 180:
        a = mix(read("o", i), trace(read("g", i), t), smooth((i - 158) / 22))
    elif t < 9:
        a = trace(read("g", i), t)
    elif t < 10.5:
        a = wipe(trace(read("g", i), t), read("m", i), smooth((t - 9) / 1.45))
    elif t < 18:
        a = read("m", i)
    elif t < 19:
        a = mix(read("m", i), read("d", i), smooth(t - 18))
    elif t < 63:
        a = read("d", i)
        if 46.65 < t < 50.98:
            a = depth(i, a)
    elif t < 64:
        a = mix(read("d", i), trace(read("g", i), t), smooth(t - 63))
    elif t < 69:
        a = trace(read("g", i), t)
    elif t < 78:
        a = boundaries(read("g", i), t)
    elif t < 86:
        a = tracking(i, read("d", i))
    elif t < 92:
        a = read("m", i)
    elif t < 99:
        a = boundaries(read("g", i), t)
    elif t < 106:
        a = read("e", i)
    elif t < 112:
        a = read("g", i)
    else:
        a = montage(i)
    for cut in [58, 69, 86, 103]:
        if abs(t - cut) < 0.20:
            z = 1 - smooth(abs(t - cut) / 0.20)
            a = scale(a, 1 + 0.025 * z)
            a = mix(a, cv.GaussianBlur(a, (23, 23), 6), 0.26 * z)
    a = cv.LUT(a, lut if 18 < t < 63 or 78 < t < 86 or 99 < t < 106 else neutral)
    active = next((v for v in labels if v[0] < t < v[1]), None)
    fade = (
        ease(t, 32.15, 44.75) if 32 < t < 45 else ease(t, *active[:2]) if active else 0
    )
    if 64 < t < 69:
        gain = falloff * (1 - 0.91 * fade * corner)
    else:
        gain = falloff * (1 - fade + fade * shade)
    if 106 < t < 112:
        gain *= 1 - 0.78 * corner * fade
    a = cv.multiply(a, cv.merge([gain] * 3), dtype=cv.CV_8U)
    if active:
        label(a, t, *active[2:], *active[:2])
    badges(a, t, i)
    if 7.65 < t < 16.5 or 60.5 < t < 68.99:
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
            ease(t, 7.65, 16.5) if t < 17 else ease(t, 60.5, 68.99),
            (64, 28, 930, 66),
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
