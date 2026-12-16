"""Bake original ornamental relief onto surveyed footprint edges of the Ann Arbor pilot.

All dimensions except source footprints, terrain and model roof heights are interpretive.
References (observation only, no media incorporated):
https://www.a2gov.org/media/wqvipujw/connectingwilliamplan__jan2013.pdf#page=35
https://www.firstmartin.com/wp-content/uploads/2018/02/201-S-Main-3rd-Floor_032024.pdf#page=1
https://annarborobserver.com/the-pretzel-bell-building/
https://www.annarbor.com/business-review/downtowns-fritz-building-on-corner-of-liberty-and-main-to-get-new-look/
https://www.hmdb.org/m.asp?m=155604
https://www.hmdb.org/m.asp?m=239321
https://www.hopkinsburns.com/michigan-theater
https://annarborobserver.com/guide/state-theatre/
"""

import argparse
from collections import defaultdict
import json
import math
from pathlib import Path

import numpy as np
from shapely import Point, orient_polygons, union_all
from shapely.geometry import shape

from build import building_height
from geography import CLIP, DATA, REPO, Terrain

STONE = "d6c4a4"
SHADE = "9f8b73"
BRASS = "d8a54c"
IRON = "313335"
GLASS = "31454c"
BONE = "ede0c4"
RED = "9a302a"
BLUE = "3b5567"
CELLS = defaultdict(lambda: defaultdict(list))


def length(v):
    return float(np.linalg.norm(v))


class Wall:
    """Local X follows a counterclockwise edge. Positive depth faces the street."""

    def __init__(self, a, b, base, roof):
        self.a = np.array(a)
        self.w = length(b - self.a)
        self.t = (b - self.a) / self.w
        self.n = self.t[[1, 0]] * [1, -1]
        self.yaw = math.atan2(self.t[1], self.t[0])
        self.base = base
        self.h = roof - base

    def part(self, u, y, d, w, h, z, color, kind="stone", roll=0, turn=0):
        east, north = self.a + self.t * u + self.n * d
        if min(w, h, z) <= 0 or not CLIP.covers(Point(east, north)):
            raise ValueError("Invalid landmark placement")
        x, n = math.floor(east / 160), math.floor(north / 160)
        p = [
            east - 160 * x,
            self.base + y,
            160 * n - north,
            self.yaw + turn,
            roll,
            w,
            h,
            z,
        ]
        CELLS[f"{x}_{n}"][kind].append([*(round(float(v), 5) for v in p), color])

    def band(self, y, h, d, color, kind="stone"):
        self.part(self.w / 2, y, d / 2 - 0.01, self.w, h, d, color, kind)

    def arch(self, u, y, r, depth=0.19):
        for i in range(17):
            a = (i + 0.5) * math.pi / 17
            self.part(
                u + r * math.cos(a),
                y + r * math.sin(a),
                depth,
                r * 0.19,
                0.29 if i == 8 else 0.17,
                0.24,
                BONE if i % 2 == 0 else STONE,
                roll=a + math.pi / 2,
            )
        for side in (-1, 1):
            self.part(u + side * r, y - 0.04, depth, 0.34, 0.15, 0.32, BONE)

    def crest(self, finish, spacing=0.77):
        for offset, h, d, c in [
            (-0.58, 0.19, 0.23, finish),
            (-0.16, 0.17, 0.42, finish),
            (0.025, 0.13, 0.54, BONE),
            (0.12, 0.055, 0.58, IRON),
        ]:
            self.band(self.h + offset, h, d, c)
        count = max(2, round(self.w / spacing))
        for u in (np.arange(count) + 0.5) * self.w / count:
            self.part(u, self.h - 0.35, 0.15, 0.16, 0.25, 0.32, finish)
            self.part(u, self.h - 0.25, 0.19, 0.22, 0.12, 0.38, BONE)

    def bay(self, u, y, w, h, depth, finish):
        # Cant the side lights back to the wall and frame the projecting oriel.
        s = w * 0.17
        face = w - 2 * s
        for level in [y - h / 2, y + h / 2]:
            self.part(u, level, depth * 0.51, w + 0.11, 0.13, depth + 0.13, finish)
            self.part(
                u, level + 0.075, depth + 0.025, w + 0.17, 0.05, 0.16, BRASS, "metal"
            )
        self.part(u, y, depth, face, h, 0.065, GLASS, "glass")
        self.part(u, y + h * 0.21, depth + 0.04, face, 0.058, 0.06, finish)
        for i in (-1, 0, 1):
            self.part(u + i * face / 2, y, depth + 0.04, 0.083, h, 0.09, finish)
        for side in (-1, 1):
            self.part(
                u + side * (w - s) / 2,
                y,
                depth / 2,
                math.hypot(s, depth),
                h,
                0.07,
                GLASS,
                "glass",
                turn=side * math.atan2(depth, s),
            )
            self.part(u + side * w / 2, y, 0.048, 0.09, h, 0.12, finish)


def bank(w, main):
    # First National's terracotta crown, carved arcade, bronze vestibule and corner clock.
    for y, h, d, color in [
        (7.37, 0.25, 0.48, BONE),
        (7.06, 0.14, 0.32, STONE),
        (6.8, 0.22, 0.16, SHADE),
    ]:
        w.band(y, h, d, color)
    count = 3 if main else 6
    pitch = w.w / count
    for i in range(count + 1):
        u = 0.36 + (w.w - 0.72) * i / count
        w.part(u, 3.67, 0.12, 0.58, 6.72, 0.3, STONE)
        for offset in [-0.19, 0.19]:
            w.part(u + offset, 3.7, 0.31, 0.065, 5.64, 0.085, BONE)
        for y in [0.66, 6.42, 6.59]:
            w.part(u, y, 0.19, 0.87, 0.18, 0.42, BONE)
    for i in range(count):
        u = (i + 0.5) * pitch
        w.arch(u, 4.3, 2.14)
        if main and i == 1:
            w.part(u, 2.21, 0.09, 4.04, 3.9, 0.22, IRON)
            for side in (-1, 1):
                w.part(u + side * 0.84, 1.86, 0.212, 1.54, 2.95, 0.075, GLASS, "glass")
                w.part(u + side * 0.16, 1.56, 0.307, 0.045, 0.87, 0.065, BRASS, "metal")
            w.part(u, 3.85, 0.29, 3.92, 0.48, 0.15, "FIRST NATIONAL BUILDING", "text")
    if main:
        w.part(1.4, 5.58, 1, 0.14, 0.14, 2, IRON, "metal")
        w.part(1.4, 5.02, 1.62, 1.32, 1.32, 0.28, BRASS, "clock", turn=math.pi / 2)
        for side in (-1, 1):
            angle = -side * math.pi / 2
            # Clock discs face traffic in both directions down Main.
            w.part(
                1.4 - side * 0.16, 5.02, 1.62, 1.1, 1.1, 0.05, BONE, "clock", turn=angle
            )
            for i in range(12):
                a = i * math.pi / 6
                w.part(
                    1.4 - side * 0.2,
                    5.02 + 0.46 * math.sin(a),
                    1.62 + side * 0.46 * math.cos(a),
                    0.095,
                    0.033,
                    0.03,
                    IRON,
                    "metal",
                    roll=a,
                    turn=angle,
                )
            for a, span in [(2.55, 0.31), (0.56, 0.42)]:
                w.part(
                    1.4 - side * 0.23,
                    5.02 + span * 0.5 * math.sin(a),
                    1.62 + side * span * 0.5 * math.cos(a),
                    span,
                    0.048,
                    0.04,
                    IRON,
                    "metal",
                    roll=a,
                    turn=angle,
                )


def pretzel(vertices, terrain, roof):
    # Wrap the offset profile around both mapped corner bevels, including the return to Liberty.
    p = vertices[[3, 4, 5, 0, 1]].copy()
    p[0] = p[1] + (p[0] - p[1]) * 16 / length(p[0] - p[1])
    base = float(terrain(*p[2])) - 240
    walls = [Wall(a, b, base, roof) for a, b in zip(p, p[1:])]
    normals = [wall.n for wall in walls]
    offsets = [normals[0]]
    for a, b in zip(normals, normals[1:]):
        offsets.append((a + b) / (1 + a @ b))
    offsets.append(normals[-1])
    for i, w in enumerate(walls):
        w.band(3.02, 0.16, 1.42, BLUE, "metal")
        for depth, y, height, tint in [
            (1.37, 2.89, 0.10, BRASS),
            (1.42, 3.04, 0.24, BLUE),
            (1.35, 3.23, 0.14, "627887"),
            (1.31, 3.34, 0.07, BRASS),
            (1.20, 3.46, 0.16, BLUE),
        ]:
            a = p[i] + depth * offsets[i]
            b = p[i + 1] + depth * offsets[i + 1]
            span = Wall(a, b, base, roof)
            span.band(y, height, 0.12, tint, "metal")
        if i in (0, 3):
            # A low painted parapet, without the neighboring Italianate cornice.
            for dy, depth, color in [
                (-0.35, 0.15, "344853"),
                (-0.18, 0.21, "536878"),
                (-0.05, 0.24, "354957"),
            ]:
                w.band(w.h + dy, 0.13, depth, color, "metal")
            for u in np.arange(0.45, w.w, 0.86):
                w.part(u, 2.91, 1.09, 0.1, 0.06, 0.10, "ffdd97", "lamp")
    corner = Wall(p[1], p[3], base, roof)
    c = corner.w / 2
    corner.part(c, 4.15, 0.82, 0.24, 1.66, 0.26, BLUE, "metal")
    corner.part(c, 4.92, 1.15, 0.29, 0.16, 1.05, BLUE, "metal")
    corner.part(c, 4.30, 1.47, 1.04, 1.04, 1.04, BRASS, "bell")
    corner.part(c, 3.79, 1.47, 0.15, 0.19, 0.15, BRASS, "lamp")
    for w in [walls[0], walls[-1]]:
        w.part(
            w.w / 2,
            4.43,
            0.28,
            min(9.0, w.w - 0.65),
            1.33,
            0.06,
            "Pretzel Bell",
            "gilt",
        )
        w.band(3.73, 0.09, 0.26, "465660")
        # Deep painted shop rails and the kick plate below the display cases.
        w.band(0.28, 0.48, 0.14, BLUE)
        for x in np.linspace(0.1, w.w - 0.1, max(3, round(w.w / 2.3) + 1)):
            w.part(x, 1.51, 0.16, 0.135, 2.78, 0.18, "304556", "metal")
            w.part(x, 2.73, 0.18, 0.23, 0.22, 0.22, BRASS, "metal")
    # Glazed corner door below the bell.
    corner.part(c, 1.38, 0.37, 1.78, 2.73, 0.16, "243335", "metal")
    for dx in [-0.397, 0.397]:
        corner.part(c + dx, 1.55, 0.47, 0.705, 1.89, 0.058, GLASS, "glass")
        corner.part(c + dx * 0.38, 1.27, 0.53, 0.039, 0.43, 0.076, BRASS, "metal")
        corner.part(c + dx, 0.38, 0.46, 0.69, 0.38, 0.065, "384b50")
    corner.part(c, 0.068, 0.55, 2.0, 0.16, 0.74, "c5bba3")


def theatre(w, state):
    width = w.w - 0.4
    center = w.w / 2
    trim = "417673" if state else RED
    w.crest(STONE)
    for i in (-1, 0, 1):
        u = center + i * w.w / 3
        w.arch(u, 6.84, 1.25)
        for side in (-1, 1):
            w.part(u + side * 1.25, 5.85, 0.13, 0.18, 2, 0.28, STONE)
    for y, h, d, col in [
        (3.58, 0.26, 2.67, trim),
        (4.21, 1.06, 2.53, BONE),
        (4.81, 0.18, 2.68, trim),
    ]:
        w.part(center, y, d / 2, width, h, d, col, "metal")
    for y in (3.48, 4.88):
        for u in np.arange(0.34, w.w - 0.28, 0.21):
            w.part(u, y, 2.71, 0.073, 0.073, 0.073, "fff0bb", "lamp")
    w.part(
        center,
        4.2,
        2.55,
        width * 0.74,
        0.44,
        0.03,
        "STATE" if state else "MICHIGAN",
        "letters",
    )
    for side in (-1, 1):
        w.part(
            center + side * (width / 2 + 0.01),
            4.21,
            1.34,
            2.2,
            0.32,
            0.03,
            "STATE" if state else "MICHIGAN",
            "letters",
            turn=side * math.pi / 2,
        )
        for u in (-0.38, 0.38):
            w.part(
                center + side * width * 0.41 + u,
                2.04,
                0.115,
                0.12,
                3.37,
                0.24,
                BRASS,
                "metal",
            )
    if state:
        w.part(center, 8.38, 1.26, 0.4, 7.2, 1.93, RED, "metal")
        for side in (-1, 1):
            for i, ch in enumerate("STATE"):
                w.part(
                    center + side * 0.215,
                    10.89 - 1.22 * i,
                    1.26,
                    1.02,
                    1.01,
                    0.03,
                    ch,
                    "text",
                    turn=side * math.pi / 2,
                )


def tower_parts(records, footprint, roof):
    """Use mapped podiums rather than extruding the parent outline through every wing."""
    polys = []
    levels = []
    for i in range(1577277308, 1577277312):
        feature = records["way/" + str(i)]
        assert feature["tags"]["building:part"] == "yes"
        polys.append(orient_polygons(shape(feature["geometry"])))
        levels.append(int(feature["tags"]["building:levels"]))
    if (
        levels != [10, 5, 5, 2]
        or footprint.symmetric_difference(union_all(polys)).area > 2.0
    ):
        raise ValueError("Recheck First National wing geometry")
    origin = np.array([-480.0, 160.0])
    base = roof - 33.5

    def local(pg):
        return (np.array(pg.exterior.coords)[:-1] - origin).round(5).tolist()

    parts = []
    for pg, n in zip(polys, levels):
        corners = np.asarray(pg.exterior.coords)
        height = base + n * 3.35
        parts.append(dict(outline=local(pg), levels=n, roof=height))
        for a, b in zip(corners, corners[1:]):
            w = Wall(a, b, base, height)
            if n == 10:
                w.crest(STONE, 0.8)
                w.band(w.h - 3.48, 0.24, 0.34, BONE)
                w.band(w.h - 3.76, 0.1, 0.24, SHADE)
                for u in [0.32, w.w - 0.32]:
                    w.part(u, 21.2, 0.05, 0.41, 24.6, 0.25, "d7c8ad")
                    w.part(u, w.h, 0.12, 0.69, 1.1, 0.49, "d9c6a3")
                # Street-facing clustered piers and spandrels follow the window rhythm.
                bays = round(w.w / 2.38)
                for i in range(1, bays):
                    x = i * w.w / bays
                    w.part(x, 20.1, 0.063, 0.26, 24.8, 0.22, BONE)
                    w.part(x, w.h - 0.79, 0.17, 0.44, 0.47, 0.31, SHADE)
            elif n == 5:
                w.band(w.h - 0.2, 0.23, 0.34, STONE)
                w.band(w.h - 0.52, 0.12, 0.26, SHADE)
    return dict(key="-3_1", base=base, outline=local(footprint), parts=parts)


def prepare(pilot, output):
    CELLS.clear()
    terrain = Terrain()
    evidence = json.loads(
        (REPO / "apps/web/public/realworld/capture/building-evidence.json").read_text()
    )

    def records(root):
        return {
            f["id"]: f
            for f in json.loads((root / "inventory.json").read_text())["features"]
        }

    original = records(pilot)
    city = records(output)
    counts = []
    for fid in (
        467844847,
        485972927,
        488659508,
        493526513,
        493526521,
        467844854,
        154202627,
        154203600,
    ):
        key = f"way/{fid}"
        f = original[key]
        footprint = orient_polygons(shape(f["geometry"]))
        if not footprint.equals(shape(city[key]["geometry"])) or not CLIP.covers(
            footprint
        ):
            raise ValueError(f"Recheck mapped landmark {key}")
        vertices = np.asarray(footprint.exterior.coords)[:-1]
        point = footprint.representative_point()
        roof = (
            float(terrain(point.x, point.y))
            - 240
            + building_height(f, footprint, evidence)
        )

        def edge(i, j, direction):
            a, b = vertices[i], vertices[j]
            w = Wall(a, b, float(terrain(*((a + b) * 0.5))) - 240, roof)
            if w.n @ direction < 0.97 or footprint.covers(
                Point((a + b) / 2 + w.n * 0.33)
            ):
                raise ValueError(f"Unexpected street alignment for {key}")
            return w

        west, east, north, south = (-1, 0), (1, 0), (0, 1), (0, -1)
        if fid == 467844847:
            tower = tower_parts(city, footprint, roof)
            bank(edge(1, 3, west), True)
            bank(edge(7, 1, north), False)
        elif fid == 485972927:
            pretzel(vertices, terrain, roof)
        elif fid == 488659508:
            # Fritz Building, 223 S Main. Two unequal display bays along Liberty.
            main = edge(3, 4, west)
            side = edge(4, 0, south)
            for front in [main, side]:
                front.crest("b25638")
                front.band(front.h - 0.69, 0.18, 0.24, "a74326")
                front.band(3.05, 0.63, 0.36, "231e1c", "metal")
                front.band(3.44, 0.12, 0.44, "b94e32")
                front.part(
                    front.w / 2,
                    3.04,
                    0.398,
                    min(front.w - 0.6, 6.8),
                    0.46,
                    0.04,
                    "CHERRY REPUBLIC",
                    "text",
                )
                for u in np.linspace(
                    0.24, front.w - 0.24, max(3, round(front.w / 4.0) + 1)
                ):
                    front.part(
                        u,
                        (front.h + 3.56) * 0.5,
                        0.11,
                        0.31,
                        front.h - 3.76,
                        0.27,
                        "af482a",
                    )
                    front.part(u, front.h - 0.62, 0.28, 0.46, 0.39, 0.24, "4e372c")
                    front.part(u, 1.62, 0.18, 0.28, 3.32, 0.26, "27231f")

            for u, width in [(5.25, 4.88), (14.5, 2.44)]:
                side.bay(u, 1.67, width, 2.12, 0.46, IRON)

        elif fid == 493526513:
            # Binder Block. Oriel windows and a corbelled cap.
            street = edge(1, 2, west)
            street.crest("956148", 0.5)
            street.bay(street.w * 0.5, 5.04, 4.15, 2.35, 0.56, "575344")
            side = edge(0, 1, north)
            side.crest("956148", 0.83)
            for front in [street, side]:
                front.band(3.27, 0.3, 0.33, "d2c7b1")
                front.band(3.08, 0.11, 0.41, "e2d6c0")
                for u in np.linspace(0.32, front.w - 0.32, round(front.w / 4.0) + 1):
                    front.part(u, 1.49, 0.18, 0.36, 3.2, 0.39, "ece1cb")
                    for h in [0.18, 2.89]:
                        front.part(u, h, 0.21, 0.54, 0.23, 0.54, "d9cfb9")
            for u in [side.w - 4.5, side.w - 13]:
                side.bay(u, 5.05, 3.43, 2.25, 0.48, "575344")
        elif fid in (493526521, 467844854):
            sides = (
                (edge(1, 2, east), edge(2, 3, north))
                if fid == 493526521
                else (edge(1, 2, west), edge(2, 3, south))
            )
            for w in sides:
                w.crest(SHADE if fid == 493526521 else STONE)
                if fid == 493526521:
                    # Painted projecting storefront, groups of steel-sash windows.
                    w.band(3.03, 0.78, 0.4, "27483e", "metal")
                    w.band(3.52, 0.15, 0.6, "345444")
                    w.band(2.64, 0.13, 0.49, "17352e")
                    w.band(0.27, 0.49, 0.21, "344f43")
                    w.band((w.h + 3.44) * 0.5, 0.2, 0.25, "ad8d68")
                    for x in np.linspace(0.2, w.w - 0.2, round(w.w / 3.6) + 1):
                        w.part(x, 1.51, 0.20, 0.24, 3.12, 0.31, "304c42", "metal")
                        w.part(x, 2.56, 0.27, 0.42, 0.19, 0.39, "b8ac87")
                        w.part(x, 0.31, 0.25, 0.36, 0.63, 0.34, "435149")
                else:
                    w.band(w.h - 3.53, 0.19, 0.21, STONE)
                for u in [0.38, w.w - 0.38]:
                    for i in np.arange(4.3, w.h - 0.75, 0.46):
                        w.part(
                            u,
                            i,
                            0.05,
                            0.55 if int(i / 0.46) % 2 else 0.72,
                            0.42,
                            0.14,
                            STONE,
                        )
        else:
            state = fid == 154203600
            w = edge(1, 2, west) if state else edge(12, 13, south)
            node = shape(
                original["node/2333048482" if state else "node/9094921615"]["geometry"]
            )
            if not footprint.covers(node):
                raise ValueError("Theater entrance is outside its mapped building")
            if state:
                mid = w.a + w.t * np.clip(
                    (np.array(node.coords[0]) - w.a) @ w.t, 5.25, w.w - 5.25
                )
                w = Wall(mid - w.t * 5.2, mid + w.t * 5.2, w.base, roof)
            theatre(w, state)
        counts.append((fid, round(roof, 2)))
    return dict(roofs=counts, cells=CELLS, tower=tower)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot", required=True, type=Path)
    result = prepare(parser.parse_args().pilot, DATA)
    path = DATA / "city-build/landmarks.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(result, separators=(",", ":"), allow_nan=False))
    print("Landmark relief", len(result["roofs"]), "buildings", len(CELLS), "cells")
