"""Bake per-cell tire wear, gutter moisture, repairs and inferred streetscape placements."""

from collections import defaultdict
from hashlib import sha256
import json
import math

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from shapely import STRtree
from shapely.geometry import Point, shape, LineString, box
from shapely.ops import unary_union
import trimesh

from geography import DATA
from lane_width import section
from markings import surface, exclusion_zones

SIZE = 1024
CELL = 160
SCALE = SIZE / CELL


def read(name):
    return json.loads((DATA / (name + ".json")).read_text())


def patches():
    """Periodic branching hairline fractures. Use a fixed seed and wrap all edges."""
    rng = np.random.default_rng(552)
    image = Image.new("L", (1024, 1024))
    draw = ImageDraw.Draw(image)
    for _ in range(19):
        start = rng.uniform(0, 1024, 2)
        angle = rng.uniform(0, 6.28)
        path = [start]
        for _ in range(rng.integers(8, 46)):
            theta = angle + rng.normal(0, 0.51)
            path.append(
                path[-1]
                + rng.uniform(3, 14) * np.array([math.cos(theta), math.sin(theta)])
            )
        value = int(rng.integers(112, 255))
        for dx in (-1024, 0, 1024):
            for dy in (-1024, 0, 1024):
                draw.line([tuple(p + [dx, dy]) for p in path], value, 2)
    return image.filter(ImageFilter.GaussianBlur(0.6))


def height(mesh, x, z):
    """Barycentric interpolation over the actual finished sidewalk."""
    vertices = mesh.triangles
    a, b, c = vertices[:, :, [0, 2]].transpose(1, 0, 2)

    def cross(u, v):
        return u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]

    d = cross(b - a, c - a)
    d[abs(d) < 1e-10] = np.nan
    u = cross([x, z] - a, c - a) / d
    v = cross(b - a, [x, z] - a) / d
    ok = np.where((u >= 0) & (v >= 0) & (u + v <= 1))[0]
    if not ok.size:
        return None
    i = ok[0]
    return float(np.array([1 - u[i] - v[i], u[i], v[i]]) @ vertices[i, :, 1])


def prepare():
    out = DATA / "street-finish"
    out.mkdir(exist_ok=True)
    patches().save(out / "fractures.png")
    inventory = read("inventory")["features"]
    catalog = read("world-build")["chunks"]
    zones = list(exclusion_zones(inventory, read("network")))
    barriers = [
        shape(f["geometry"]).buffer(0.55) for f in inventory if f["kind"] == "building"
    ]
    carriageways, tracks, works, candidates = [], [], [], []
    for f in inventory:
        t = f["tags"]
        if f["kind"] != "road" or not surface(t):
            continue
        line = shape(f["geometry"])
        if line.geom_type != "LineString":
            continue
        if t["highway"] in {"path", "steps", "footway", "cycleway", "pedestrian"}:
            barriers.append(line.buffer(1.6))
            continue
        if t["highway"] in {"construction", "elevator", "corridor"}:
            continue
        lanes, _, _, width, _ = section(t)
        carriageways.append(line.buffer(width / 2))
        if t["highway"] in {"service", "track", "living_street"}:
            continue
        for lane in range(lanes):
            center = (lane + 0.5) * width / lanes - width / 2
            for tire in (-0.76, 0.76):
                tracks.append(line.offset_curve(center + tire))
        seed = int(sha256(f["id"].encode()).hexdigest()[:8], 16)
        rng = np.random.default_rng(seed)
        for distance in np.arange(rng.uniform(7, 28), line.length - 4, 48.0):
            a = line.interpolate(distance)
            b = line.interpolate(distance + rng.uniform(0.7, 3.2))
            offset = rng.uniform(-0.3, 0.3) * width
            works.append(
                LineString([a, b])
                .offset_curve(offset)
                .buffer(rng.uniform(0.3, 1.0), cap_style="square")
            )
        if t["highway"] not in {"primary", "secondary", "tertiary"}:
            continue
        for side in (1, -1):
            for i, distance in enumerate(
                np.arange(4 + ((seed + side * 5) % 9), line.length - 2, 8.25)
            ):
                a = line.interpolate(distance)
                b = line.interpolate(distance + 1)
                yaw = math.atan2(b.y - a.y, b.x - a.x)
                kind = (
                    "street_lamp",
                    "planter",
                    "bench",
                    "street_lamp",
                    "waste_basket",
                    "planter",
                    "street_lamp",
                    "parking_meter",
                    "planter",
                    "fire_hydrant",
                )[(i + seed + 2 * side) % 10]
                for setback in (0.91, 1.44, 2.14):
                    x = a.x - side * math.sin(yaw) * (width / 2 + setback)
                    y = a.y + side * math.cos(yaw) * (width / 2 + setback)
                    candidates.append(
                        (
                            kind,
                            f["id"],
                            x,
                            y,
                            yaw + (math.pi if side < 0 else 0),
                            distance,
                            side,
                        )
                    )
    street = unary_union(carriageways)
    barriers.extend([street, *zones])
    for key, items in read("trees").items():
        x, y = catalog[key]["origin"]
        barriers.extend(Point(x + p[0], y - p[2]).buffer(1.45) for p in items)
    for key, items in read("furniture").items():
        x, y = catalog[key]["origin"]
        for item in items:
            u, _, v = item["position"]
            barriers.append(
                Point(x + u, y - v).buffer(10 if item["kind"] == "street_lamp" else 2.4)
            )
    obstacles = STRtree(barriers)
    by_cell = defaultdict(list)
    for item in candidates:
        by_cell[f"{math.floor(item[2]/CELL)}_{math.floor(item[3]/CELL)}"].append(item)
    accepted, taken = [], set()
    layers = [STRtree(v) for v in (tracks, [street.boundary], works)]
    report = {}
    for key, chunk in catalog.items():
        x, y = chunk["origin"]
        tile = box(x - 2, y - 2, x + CELL + 2, y + CELL + 2)

        def pixel(p):
            return (round((p[0] - x) * SCALE), round((p[1] - y) * SCALE))

        maps = []
        for k, tree in enumerate(layers):
            image = Image.new("L", (SIZE, SIZE))
            draw = ImageDraw.Draw(image)
            for j in sorted(tree.query(tile)):
                poly = tree.geometries[j].intersection(tile)
                for part in getattr(poly, "geoms", [poly]):
                    if part.is_empty:
                        continue
                    if part.geom_type == "LineString":
                        draw.line([pixel(p) for p in part.coords], 255, (3, 9, 1)[k])
                    elif part.geom_type == "Polygon":
                        draw.polygon(
                            [pixel(p) for p in part.exterior.coords],
                            fill=151,
                            outline=255,
                            width=1,
                        )
            maps.append(image.filter(ImageFilter.GaussianBlur((1.18, 2.6, 0.7)[k])))
        image = Image.merge("RGB", maps)
        if image.getbbox():
            image.save(out / (key + ".png"))
        mesh = trimesh.load_scene(
            DATA / "chunks" / chunk["file"], process=False
        ).geometry
        placements = []
        if "apron" in mesh:
            for kind, source, e, n, yaw, distance, side in by_cell[key]:
                p = Point(e, n)
                identity = (source, distance, side)
                if (
                    identity in taken
                    or obstacles.query(
                        p,
                        predicate="dwithin",
                        distance=0.92 if kind == "bench" else 0.52,
                    ).size
                ):
                    continue
                if any(
                    p.distance(q)
                    < (
                        {"street_lamp": 17, "waste_basket": 22, "fire_hydrant": 48}.get(
                            kind, 5
                        )
                        if kind == other
                        else 3.0
                    )
                    for q, other in accepted
                ):
                    continue
                h = height(mesh["apron"], e - x, y - n)
                if h is None:
                    continue
                taken.add(identity)
                accepted.append((p, kind))
                placements.append(
                    dict(
                        kind=kind,
                        source=source,
                        position=[e - x, h, y - n],
                        yaw=yaw,
                        mast=False,
                        confidence="procedural",
                    )
                )
        report[key] = dict(
            sha256=chunk["sha256"], surface=bool(image.getbbox()), placements=placements
        )
    (out / "cells.json").write_text(json.dumps(report, allow_nan=False))
    print(
        len(report),
        "cells",
        len(accepted),
        "inferred furnishings",
        sum(k == "street_lamp" for _, k in accepted),
        "lamps",
    )


if __name__ == "__main__":
    prepare()
