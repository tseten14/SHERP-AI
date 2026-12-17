"""Author repeatable sidewalk slabs, tree grates and recessed masonry openings."""

import math
import numpy as np
from PIL import Image, ImageDraw


def pavement(source):
    # Four 1.45-metre panels. Retain the original concrete grain across joints.
    im = source.convert("L").resize((512, 512))
    grain = np.asarray(im, dtype=float)
    grain = np.clip((grain - grain.mean()) * 0.55, -30, 30)
    albedo = Image.fromarray(
        np.uint8(np.clip(grain[:, :, None] + [172, 167, 156], 0, 255))
    )
    draw = ImageDraw.Draw(albedo)
    for n in (0, 256):
        draw.line((n, 0, n, 511), fill=(93, 90, 84), width=2)
        draw.line((0, n, 511, n), fill=(93, 90, 84), width=2)
        draw.line((n + 2, 0, n + 2, 511), fill=(187, 182, 171))
        draw.line((0, n + 2, 511, n + 2), fill=(187, 182, 171))
    return albedo


def grate():
    im = Image.new("RGB", (256, 256), (62, 62, 55))
    draw = ImageDraw.Draw(im)
    for r in range(23, 121, 9):
        for degree in range(0, 360, 30):
            draw.arc(
                (128 - r, 128 - r, 128 + r, 128 + r),
                degree + 2,
                degree + 28,
                fill=(27, 27, 23),
                width=4,
            )
    draw.ellipse((105, 105, 151, 151), fill=(73, 60, 46))
    draw.rectangle((1, 1, 254, 254), outline=(39, 39, 34), width=4)
    return im


def upper_wall(edge, seg, bottom, roof, floors, material, recess, vertex, batches):
    start, end = np.asarray(edge, dtype=float)
    length = np.linalg.norm(end - start)
    direction = (end - start) / length
    normal = np.array([direction[1], -direction[0]])
    bays = max(1, round(length / 6.7))
    repeat = bays if length > 3 else length / 6.7
    if material.endswith("_pier"):
        repeat = length / 1.45
        floors = (roof - bottom) / 1.45
    u0, u1 = [
        np.dot(np.array(pt) - start, direction) / length * repeat for pt in seg.coords
    ]
    target = batches[material]

    def point(u, v, depth):
        pos = start + direction * (u / repeat * length) - normal * depth
        return vertex(*pos, bottom + (roof - bottom) * v / floors)

    def quad(left, right, low, high, depth=0):
        coords = [(left, low), (right, low), (right, high), (left, high)]
        target.face([point(u, v, depth) for u, v in coords], coords)

    if not recess:
        quad(u0, u1, 0, floors)
        return
    # The three openings coincide with the photographed windows in each upper-storey tile.
    ranges = [
        (0, 0.09, False),
        (0.09, 0.264, True),
        (0.264, 0.405, False),
        (0.405, 0.575, True),
        (0.575, 0.725, False),
        (0.725, 0.90, True),
        (0.90, 1, False),
    ]
    for bay in range(math.floor(max(0, u0)), min(bays, math.ceil(u1))):
        for low, high, opening in ranges:
            a, b = max(u0, bay + low), min(u1, bay + high)
            if b - a < 0.0001:
                continue
            if not opening:
                quad(a, b, 0, floors)
                continue
            for level in range(floors):
                sill, lintel = level + 0.115, level + 0.846
                quad(a, b, level, sill)
                quad(a, b, sill, lintel, 0.12)
                quad(a, b, lintel, level + 1)
                # Preserve the reveal through chunk boundaries, without creating false end caps.
                for left, right, h0, h1 in [
                    (a, b, sill, sill),
                    (b, a, lintel, lintel),
                    (a, a, lintel, sill),
                    (b, b, sill, lintel),
                ]:
                    if left == right and not (
                        abs(left - (bay + low)) < 0.0001
                        or abs(left - (bay + high)) < 0.0001
                    ):
                        continue
                    uv = [
                        (left, h0),
                        (right, h1),
                        (right, h1 + 0.001),
                        (left, h0 + 0.001),
                    ]
                    target.face(
                        [
                            point(left, h0, 0),
                            point(right, h1, 0),
                            point(right, h1, 0.12),
                            point(left, h0, 0.12),
                        ],
                        uv,
                    )
