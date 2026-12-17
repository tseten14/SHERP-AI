"""Place the State Street portico along the western projection of Angell Hall."""

import math
import numpy as np
from shapely.geometry.polygon import orient


def add(footprint, terrain, out):
    # The west edge has four survey segments across the eight-column portico.
    ring = list(orient(footprint, 1).exterior.coords)
    forward = [p for p in ring if p[0] < footprint.bounds[0] + 1.0]
    first, last = min(forward, key=lambda p: p[1]), max(forward, key=lambda p: p[1])
    axis = np.subtract(last, first)
    width = np.linalg.norm(axis)
    axis /= width
    outward = np.array([-axis[1], axis[0]])
    mid = (np.array(first) + last) / 2
    yaw = math.atan2(axis[1], axis[0])
    h = float(terrain(*mid)) - 240

    def part(key, u, y, reach, w, height, depth):
        x, n = mid + axis * u + outward * reach
        ix, iy = math.floor(x / 160), math.floor(n / 160)
        out[f"{ix}_{iy}"].append(
            [key, x - ix * 160, h + y, iy * 160 - n, yaw, w, height, depth]
        )

    for j in range(5):
        part(
            "stonework",
            0,
            0.12 + j * 0.17,
            1.95 - j * 0.19,
            width + 0.8 - j * 0.16,
            0.24,
            3.9 - j * 0.38,
        )
    for u in np.linspace(-width / 2 + 1.55, width / 2 - 1.55, 8):
        part("stonework", u, 0.92, 1.62, 1.77, 0.3, 1.77)
        part("moulding", u, 1.18, 1.62, 1.62, 0.22, 1.62)
        part("fluted", u, 7.13, 1.62, 1.48, 11.72, 1.48)
        part("moulding", u, 13.07, 1.62, 1.71, 0.35, 1.71)
        part("stonework", u, 13.39, 1.62, 1.9, 0.31, 1.9)
    for label, y, reach, w, height, depth in [
        ("stonework", 13.83, 1.15, width + 0.7, 0.6, 3.15),
        ("stonework", 14.26, 1.2, width + 1.05, 0.26, 3.4),
        ("stonework", 16.35, 1.3, width + 1.35, 0.32, 3.7),
    ]:
        part(label, 0, y, reach, w, height, depth)
