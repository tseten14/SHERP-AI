"""Build independent terrain-aligned city cells once, outside the game and Git."""

import argparse
from collections import defaultdict
import hashlib
import json
import math
import multiprocessing
import struct
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import shapely as sh
from shapely.geometry import shape, box, LineString
from shapely.ops import split

from geography import DATA, CLIP
from city_extent import local_boundary
from city_rasters import CityTerrain, CityOrtho
from lane_width import section
from markings import exclusion_zones
from network import WALK, SKIP

CELL = 160
STEP = 10
BUILD = DATA / "city-build"
# One diagonal per square, shared by terrain, asphalt, markings and paving.
CORNERS = np.array([[[0, 0], [1, 0], [0, 1]], [[1, 1], [0, 1], [1, 0]]])
GRID = (
    (np.indices((16, 16)).reshape(2, -1).T[:, None, None, :] + CORNERS) * STEP
).reshape(-1, 3, 2)


def tiles(place):
    w, s, e, n = place.bounds
    for i in range(math.floor(w / CELL), math.ceil(e / CELL)):
        for j in range(math.floor(s / CELL), math.ceil(n / CELL)):
            x, y = i * CELL, j * CELL
            tile = box(x, y, x + CELL, y + CELL)
            if place.intersects(tile):
                yield f"{i}_{j}", x, y, CLIP.covers(tile)


def union(parts):
    return sh.union_all(parts, grid_size=0.002)


def triangles(polys):
    coords = sh.get_coordinates(sh.get_parts(sh.constrained_delaunay_triangles(polys)))
    return coords.reshape(-1, 4, 2)[:, :3]


def numeric(value, default):
    try:
        return float(str(value).split()[0])
    except (ValueError, IndexError):
        return default


class Cell:
    def __init__(self, x, y):
        self.base = np.array([x, y])
        self.tile = box(x, y, x + CELL, y + CELL)
        axis = np.arange(0, CELL + STEP, STEP)
        self.grid = terrain(*np.meshgrid(x + axis, y + axis)) - 240
        self.planes = sh.polygons(GRID + self.base)
        self.batches = defaultdict(list)

    def z(self, xy):
        relative = np.clip((xy - self.base) / STEP, 0, CELL / STEP)
        i, j = np.minimum(relative.astype(int), CELL // STEP - 1).T
        u, v = relative.T - [i, j]
        h = self.grid
        a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
        return (
            a + (b - a) * u + (c - a) * v + (d - b - c + a) * np.maximum(0, u + v - 1)
        )

    def vertices(self, xy, z):
        x, y = (xy - self.base).T
        return np.column_stack((x, z, -y))

    def surface(self, label, poly, lift=0, roof=None):
        if label == "ground":
            coords = GRID + self.base
        elif poly.is_empty:
            return
        elif roof is not None:
            coords = triangles(poly)
        else:
            sh.prepare(poly)
            planes = self.planes[sh.intersects(poly, self.planes)]
            coords = triangles(sh.intersection(planes, poly))
        if not len(coords):
            return
        a, b, c = coords.transpose(1, 0, 2)
        det = (b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]
        # Godot considers clockwise triangles front-facing.
        coords[det > 0] = coords[det > 0, ::-1]
        xy = coords[np.abs(det) > 0.00001].reshape(-1, 2)
        z = roof(xy) if roof is not None else self.z(xy) + lift
        uv = xy / {"apron": 1.87, "tree_well": 1.46}.get(label, 2.9)
        if label in ("ground", "roof"):
            uv = (xy - self.base) / CELL
            uv[:, 1] = 1 - uv[:, 1]
        self.batches[label].append((self.vertices(xy, z), uv))

    def building(self, g, f, seed):
        tags = f["tags"]
        centroid = g.representative_point()
        floor = float(terrain(centroid.x, centroid.y)) - 240
        kind = tags.get("building")
        house = kind in {
            "house",
            "detached",
            "bungalow",
            "terrace",
            "residential",
            "garage",
        } or (kind == "yes" and g.area < 280)
        levels = numeric(
            tags.get("building:levels"),
            1 if kind in {"garage", "shed"} or g.area < 65 else (2 if house else 3),
        )
        h = np.clip(
            numeric(f.get("height_m", tags.get("height")), levels * 3.35), 2.4, 120
        )
        label = (
            str(seed % 5)
            if house
            else ("office" if h >= 20 else ("red" if seed % 3 else "cream"))
        )
        shell = sh.orient_polygons(g.intersection(self.tile))
        pitched = house and tags.get("roof:shape") not in ("flat", "terrace")
        parts = [shell]
        if pitched:
            # GEOS can test parallel calipers during the minimum-area search.
            with np.errstate(divide="ignore", invalid="ignore"):
                rect = np.asarray(g.minimum_rotated_rectangle.exterior.coords)[:4]
            if not np.all(np.isfinite(rect)):
                raise ValueError("Non-finite roof bounds")
            sides = np.roll(rect, -1, axis=0) - rect
            side = sides[np.argmin(np.linalg.norm(sides, axis=1))]
            span = max(0.1, np.linalg.norm(side))
            axis = side / span
            center = rect.mean(axis=0)
            along = np.array([-axis[1], axis[0]]) * 1000
            ridge = LineString([center - along, center + along])
            parts = [
                pg
                for p in sh.get_parts(shell)
                if p.geom_type == "Polygon"
                for pg in split(p, ridge).geoms
            ]

        def top(xy):
            z = np.full(len(xy), floor + h)
            if pitched:
                z += min(3.2, span * 0.31) * np.maximum(
                    0, 1 - 2 * np.abs((xy - center) @ axis) / span
                )
            return z

        segments = []
        for part in parts:
            if part.area < 0.005:
                continue
            self.surface("roof", part, roof=top)
            for ring in sh.get_rings(sh.orient_polygons(sh.get_parts(part))):
                p = sh.get_coordinates(ring)
                segments.extend(zip(p[:-1], p[1:]))
        if not segments:
            return
        a, b = np.array(segments).transpose(1, 0, 2)
        length = np.linalg.norm(a - b, axis=1)
        # Don't close the footprint along artificial grid cuts or the gable ridge.
        cut = np.any((a == b) & ((a == self.base) | (a == self.base + CELL)), axis=1)
        if pitched:
            cut |= (np.abs((a - center) @ axis) < 0.001) & (
                np.abs((b - center) @ axis) < 0.001
            )
        keep = (length > 0.02) & ~cut
        a, b, length = a[keep], b[keep], length[keep]
        low = np.minimum(np.minimum(self.z(a), self.z(b)), floor) - 0.55
        u = np.maximum(1, np.rint(length / (7 if house else 9)))
        xy = np.stack((a, a, b, a, b, b), axis=1).reshape(-1, 2)

        def walls(mat, base, ha, hb):
            z = np.stack((base, ha, hb, base, hb, base), axis=1).ravel()
            v = np.maximum(1, np.rint(((ha + hb) * 0.5 - base) / 3.4))
            uv = np.stack(
                (u[:, None] * [0, 0, 1, 0, 1, 1], v[:, None] * [1, 0, 0, 1, 0, 1]),
                axis=2,
            )
            self.batches[mat].append((self.vertices(xy, z), uv.reshape(-1, 2)))

        if (
            not house
            and h > 6
            and kind in ("retail", "commercial", "office", "apartments")
        ):
            sill = np.full(len(a), floor + 3.4)
            walls("storefront", low, sill, sill)
            low = sill
        walls(label, low, top(a), top(b))

    def save(self, path):
        with path.open("wb") as file:
            for label, items in self.batches.items():
                verts, uv = map(np.concatenate, zip(*items))
                if not len(verts):
                    continue
                if not np.isfinite(verts).all() or not np.isfinite(uv).all():
                    raise ValueError(f"Invalid triangle data in {path} {label}")
                a, b, c = verts.reshape(-1, 3, 3).transpose(1, 0, 2)
                norms = np.cross(c - a, b - a)
                norms /= np.maximum(np.linalg.norm(norms, axis=1, keepdims=True), 1e-9)
                file.write(
                    struct.pack("<I", len(label))
                    + label.encode()
                    + struct.pack("<I", len(verts))
                )
                for data in (verts, norms.repeat(3, axis=0), uv):
                    file.write(data.astype("<f4").tobytes())


def roadway(line, t, groups, mask, base):
    highway = t.get("highway")
    if (
        not highway
        or highway in SKIP
        or t.get("area") == "yes"
        or t.get("indoor") == "yes"
    ):
        return
    if highway in WALK:
        crossing = t.get("footway") == "crossing" or t.get("cycleway") == "crossing"
        groups["crossing" if crossing else "path"].append(
            line.buffer(1.15 if crossing else 0.94, quad_segs=2)
        )
        if t.get("footway") == "sidewalk" and not t.get("bridge"):
            groups["margin"].append(line.buffer(2.95, quad_segs=3))
        if crossing:
            # Transverse bars with equal gaps across the marked crossing.
            d = np.arange(0.4, line.length - 0.15, 0.86)
            p = sh.get_coordinates(sh.line_interpolate_point(line, d))
            q = sh.get_coordinates(sh.line_interpolate_point(line, d + 0.36))
            side = ((q - p) * [-1, 1])[:, ::-1] * 3.05
            groups["crosswalk"].extend(
                sh.polygons(np.stack((p - side, p + side, q + side, q - side), axis=1))
            )
        return
    total, forward, _, width, two_way = section(t)
    groups["asphalt"].append(line.buffer(width / 2, quad_segs=3))
    if highway in ("service", "track", "living_street") or line.length < 2:
        return

    def wear(offset, color):
        for part in sh.get_parts(line.offset_curve(offset, quad_segs=2)):
            points = (sh.get_coordinates(part) - base) * 1.6
            if len(points) > 1:
                mask.line(points.flatten().tolist(), fill=color, width=1)

    for side in (-1, 1):
        wear(side * (width / 2 - 0.22), (0, 190, 0))
    lane = width / total
    for i in range(total):
        for track in (-0.78, 0.78):
            wear((i + 0.5) * lane - width / 2 + track, (165, 0, 0))
    if total < 2 or highway == "residential" or t.get("lane_markings") == "no":
        return
    shared_turn = two_way and total == 3 and t.get("lanes:both_ways") == "1"
    for i in range(1, total):
        # Shapely positive offsets lie left of the OSM way. Count from the right.
        offset = i * lane - width / 2
        if shared_turn or (i == forward and two_way):
            gaps = [math.copysign(0.115, offset)] if shared_turn else [-0.115, 0.115]
            for gap in gaps:
                stripe = line.offset_curve(offset + gap, quad_segs=2)
                groups["paint"].append(
                    stripe.buffer(0.055, cap_style="flat", quad_segs=2)
                )
            if not shared_turn:
                continue
            offset -= gaps[0]
        stripe = line.offset_curve(offset, quad_segs=2) if offset else line
        d = np.arange(0, stripe.length - 0.15, 9)
        if len(d):
            a = sh.get_coordinates(sh.line_interpolate_point(stripe, d))
            b = sh.get_coordinates(sh.line_interpolate_point(stripe, d + 3))
            groups["paint" if shared_turn else "lane_dash"].extend(
                sh.buffer(
                    sh.linestrings(np.stack((a, b), axis=1)), 0.06, cap_style="flat"
                )
            )


def build(job):
    key, x, y, _ = job
    cell = Cell(x, y)
    groups = defaultdict(list)
    mask = Image.new("RGB", (256, 256))
    draw = ImageDraw.Draw(mask)
    trees, props, signals = [], [], []
    count = 0
    around = cell.tile.buffer(16, join_style="mitre")
    for index in sorted(spatial.query(around, predicate="intersects")):
        f = features[index]
        g = geoms[index]
        t = f["tags"]
        kind = f["kind"]
        seed = int(hashlib.sha256(f["id"].encode()).hexdigest()[:8], 16)
        if kind == "road":
            # Anchor dashed paint to the original way start across cell boundaries.
            for line in sh.get_parts(g):
                if line.geom_type == "LineString" and line.intersects(around):
                    roadway(line, t, groups, draw, cell.base)
        elif kind == "building" and cell.tile.intersects(g):
            for part in sh.get_parts(g):
                if (
                    part.geom_type == "Polygon"
                    and part.area > 1
                    and part.intersects(cell.tile)
                ):
                    cell.building(part, f, seed)
                    groups["building"].append(part)
                    count += 1
        elif kind == "area":
            if t.get("natural") == "water" or t.get("water"):
                groups["water"].append(g)
            elif t.get("amenity") == "parking" or t.get("landuse") == "parking":
                groups["parking"].append(g)
            elif (
                t.get("landuse") in ("grass", "meadow")
                or t.get("natural") == "grassland"
                or t.get("leisure") == "park"
            ):
                groups["lawn"].append(g)
            elif t.get("natural") == "wood" or t.get("landuse") == "forest":
                groups["wood"].append(g)
        elif kind == "waterway":
            groups["water"].append(
                g.buffer(2.3 if t.get("waterway") == "river" else 1.15, quad_segs=2)
            )
        elif kind in ("point", "tree") and x <= g.x < x + CELL and y <= g.y < y + CELL:
            pos = cell.vertices(np.array([[g.x, g.y]]), cell.z(np.array([[g.x, g.y]])))[
                0
            ].tolist()
            if kind == "tree":
                trees.append(pos + [2.3 + (seed % 42) / 10, (seed % 628) * 0.01])
            elif t.get("highway") == "traffic_signals":
                signals.append((g, f["id"]))
            else:
                label = t.get("amenity", t.get("highway", t.get("emergency")))
                if label in {
                    "street_lamp",
                    "bench",
                    "waste_basket",
                    "parking_meter",
                    "fire_hydrant",
                }:
                    props.append(
                        dict(kind=label, position=pos, source=f["id"], yaw=0.0)
                    )

    def layer(name):
        # Drop clipped line and point contacts before subsequent areal overlays.
        return union(groups[name]).intersection(cell.tile).buffer(0)

    road = layer("asphalt")
    path = layer("path").difference(road)
    cell.surface("ground", cell.tile)
    cell.surface("asphalt", road, 0.17)
    cell.surface("path", path, 0.29)
    clear = union([junctions[i] for i in junction_index.query(cell.tile)])
    for label in ("paint", "lane_dash"):
        cell.surface(label, layer(label).intersection(road).difference(clear), 0.174)
    cell.surface("crosswalk", layer("crosswalk").intersection(road), 0.174)
    parking = layer("parking").difference(road.union(path))
    water = layer("water").difference(road)
    occupied = union([road, path, parking, water]).buffer(0)
    lawn = layer("lawn").difference(occupied)
    apron = layer("margin").difference(occupied.union(lawn))
    for label, poly, height in [
        ("parking", parking, 0.085),
        ("water", water, 0.066),
        ("lawn", lawn, 0.045),
        ("apron", apron, 0.278),
    ]:
        cell.surface(label, poly, height)
    paved = path.union(apron)
    sh.prepare(paved)
    wells = []
    for tx, _, tz, _, _ in trees:
        well = box(x + tx - 0.73, y - tz - 0.73, x + tx + 0.73, y - tz + 0.73)
        if paved.covers(well):
            wells.append(well)
    if wells:
        cell.surface("tree_well", union(wells), 0.306)
    if groups["wood"]:
        rng = np.random.default_rng((x * 257 + y) & 0xFFFFFFFF)
        p = cell.base + rng.uniform(0, CELL, (155, 2))
        forest = layer("wood").difference(
            union([road, path, *groups["building"]]).buffer(2)
        )
        p = p[sh.contains_xy(forest, *p.T)]
        for point in cell.vertices(p, cell.z(p)):
            trees.append(point.tolist() + [rng.uniform(3, 6.4), rng.uniform(0, 6.28)])
    for point, source in signals:
        if road.is_empty:
            continue
        edge = sh.get_coordinates(sh.shortest_line(point, road.boundary))
        if len(edge) == 2:
            d = edge[1] - edge[0]
            distance = np.linalg.norm(d)
            if distance < 0.2 or distance > 18:
                continue
            p = edge[1:] + d / distance * 1.1
            if not cell.tile.contains(sh.Point(*p[0])) or road.contains(
                sh.Point(*p[0])
            ):
                continue
            pos = cell.vertices(p, cell.z(p))[0].tolist()
            props.append(
                dict(
                    kind="cabinet",
                    position=pos,
                    source=source,
                    yaw=math.atan2(-d[0], d[1]),
                    mast=True,
                )
            )
    # Recast input includes the two-metre border needed to weld adjacent regions.
    walk = (
        union(groups["path"])
        .difference(union(groups["asphalt"]))
        .union(union(groups["crossing"]))
    )
    walk = walk.intersection(cell.tile.buffer(2)).difference(
        union(groups["building"]).buffer(0.25)
    )
    if walk.area > 1:
        xy = triangles(walk.segmentize(5))
        a, b, c = xy.transpose(1, 0, 2)
        flip = (b - a)[:, 0] * (c - a)[:, 1] > (b - a)[:, 1] * (c - a)[:, 0]
        xy[flip] = xy[flip, ::-1]
        p = xy.reshape(-1, 2)
        (BUILD / (key + ".faces")).write_bytes(
            cell.vertices(p, terrain(*p.T) - 239.72).astype("<f4").tobytes()
        )
    cell.save(BUILD / (key + ".bin"))
    ortho.tile(x, y, CELL).save(BUILD / (key + ".jpg"), quality=94, subsampling=0)
    if not road.is_empty:
        mask.filter(ImageFilter.GaussianBlur(0.62)).save(
            BUILD / (key + ".png"), compress_level=1
        )
    record = dict(trees=trees, props=props, buildings=count, road=round(road.area, 2))
    (BUILD / (key + ".json")).write_text(json.dumps(record, separators=(",", ":")))
    return count, len(trees), road.area


def main():
    global terrain, ortho, features, geoms, spatial, junctions, junction_index
    parser = argparse.ArgumentParser()
    parser.add_argument("--jobs", type=int, default=8)
    parser.add_argument(
        "--resume",
        action="store_true",
        help="Reuse completed tiles of this exact build",
    )
    args = parser.parse_args()
    start = time.monotonic()
    BUILD.mkdir(parents=True, exist_ok=True)
    source = json.loads((DATA / "inventory.json").read_text())
    place = local_boundary()
    jobs = list(tiles(place.buffer(source["buffer_m"])))
    (BUILD / "cells.json").write_text(json.dumps(jobs))
    work = [
        j
        for j in jobs
        if not j[3] and not (args.resume and (BUILD / (j[0] + ".json")).exists())
    ]
    print(len(jobs), "cells,", len(work), "to build", flush=True)
    features = source["features"]
    geoms = [shape(f["geometry"]) for f in features]
    spatial = sh.STRtree(geoms)
    network = json.loads((DATA / "network.json").read_text())
    if "chunks" not in network:
        network = json.loads((DATA / "network-full.json").read_text())
    junctions = list(exclusion_zones(features, network))
    junction_index = sh.STRtree(junctions)
    del network
    terrain, ortho = CityTerrain(), CityOrtho()
    # The read-only rasters and index are shared copy-on-write by authoring workers.
    with multiprocessing.get_context("fork").Pool(args.jobs) as pool:
        for i, _ in enumerate(pool.imap_unordered(build, work, chunksize=3), 1):
            if i % 250 == 0 or i == len(work):
                print(
                    i,
                    "cells prepared in",
                    round(time.monotonic() - start, 1),
                    "s",
                    flush=True,
                )


if __name__ == "__main__":
    main()
