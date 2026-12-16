"""Bake independent GPU meshes per projected 160 m cell from the normalized inventory."""

from collections import defaultdict
import argparse
import hashlib
import json
import math
import re

import numpy as np
from PIL import Image, ImageDraw
from shapely import STRtree, constrained_delaunay_triangles, get_parts
from shapely.geometry import LineString, box, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union, substring, split
import trimesh
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals

from street_surfaces import pavement, grate, upper_wall
from aerial import Orthophoto
from road_surface import conform_paint
from lane_width import section
from geography import CLIP, DATA, REPO, Terrain, digest

CELL = 160
BASE = 240
WALK = {"footway", "cycleway", "pedestrian", "steps", "path"}
EXCLUDE = {"corridor", "construction", "elevator"}


def number(value, default):
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(?:m)?", str(value))
    return float(match[1]) if match else default


def facade(brick, glass, style):
    im = Image.new("RGB", (128, 128), brick)
    d = ImageDraw.Draw(im)
    interiors = Image.open(
        REPO / "apps/web/public/realworld/window-interiors.webp"
    ).convert("RGB")
    for y in range(0, 128, 5):
        d.line((0, y, 127, y), fill=tuple(int(c * 0.85) for c in brick))
        for x in range((y // 5 % 2) * 10, 128, 20):
            d.line((x, y, x, y + 4), fill=tuple(int(c * 0.85) for c in brick))
    for x in [13, 72] if style != 2 else [7, 69]:
        d.rectangle((x, 18, x + 42, 91), fill=(60, 55, 52))
        d.rectangle((x + 3, 21, x + 39, 87), fill=glass)
        d.polygon(
            [(x + 3, 21), (x + 33, 21), (x + 3, 62)],
            fill=tuple(min(255, c + 22) for c in glass),
        )
        edge = interiors.width // 4
        col = (style + int(x > 64)) % 4
        row = style % 3
        patch = interiors.crop(
            (col * edge, row * edge, (col + 1) * edge, (row + 1) * edge)
        ).resize((37, 67))
        im.paste(patch, (x + 3, 21))
        d.line((x + 20, 21, x + 20, 88), fill=(84, 82, 77), width=3)
        d.line((x + 3, 45, x + 39, 45), fill=(72, 74, 72), width=3)
        d.rectangle((x - 2, 91, x + 44, 97), fill=(170, 158, 138))
    d.rectangle((0, 121, 128, 127), fill=tuple(int(c * 0.78) for c in brick))
    return im


def material(name, color, texture=None, rough=0.85):
    return PBRMaterial(
        name=name,
        baseColorFactor=list(color) + [255],
        baseColorTexture=texture,
        roughnessFactor=rough,
        metallicFactor=0,
        doubleSided=True,
    )


class Batch:
    def __init__(self):
        self.vertices = []
        self.faces = []
        self.uv = []

    def face(self, v, uv):
        i = len(self.vertices)
        self.vertices.extend(v)
        self.uv.extend(uv)
        self.faces.extend((i, i + j, i + j + 1) for j in range(1, len(v) - 1))

    def mesh(self, mat):
        return trimesh.Trimesh(
            vertices=self.vertices,
            faces=self.faces,
            visual=TextureVisuals(uv=self.uv, material=mat),
            process=False,
        )


def polygons(g):
    if g.geom_type == "Polygon":
        yield g
    elif hasattr(g, "geoms"):
        for child in g.geoms:
            yield from polygons(child)


def burton_tower(footprint, tile, floor, terrain, vertex, surface, batches):
    """Bake the photographed sides and stepped crown of the mapped carillon."""
    # Intermediate survey vertices along a straight wall must share one photo.
    outline = footprint.simplify(0.06)
    # Bell floor and overall height follow the campus reference. The three
    # upper setbacks use the same estimated dimensions as the credited atlas study.
    height = 192 * 0.3048
    bell_floor = 120 * 0.3048
    bands = [
        ("tower_shaft", 0, 0, bell_floor),
        ("belfry", 0, bell_floor, 49.1),
        ("crown", 0, 49.1, 52.3),
        ("crown", 0.34, 52.3, 55.1),
        ("crown", 0.71, 55.1, 57.8),
        ("crown", 0.95, 57.8, height),
    ]
    previous = outline
    for name, inset, bottom, top in bands:
        ring = outline.buffer(-inset, join_style="mitre") if inset else outline
        if inset:
            for ledge in polygons(previous.difference(ring).intersection(tile)):
                surface(ledge, "roof", level=floor + bottom)
        coords = list(orient(ring, sign=1).exterior.coords)
        for start, end in zip(coords, coords[1:]):
            edge = LineString([start, end])
            clipped = edge.intersection(tile)
            if clipped.geom_type != "LineString" or clipped.length < 0.001:
                continue
            a, b = np.asarray(clipped.coords)
            axis = np.subtract(end, start) / edge.length**2
            u, v = np.dot(a - start, axis), np.dot(b - start, axis)
            low = floor + bottom if bottom else min(terrain(*a), terrain(*b)) - 0.4
            v0, v1 = (0, 1)
            if name == "crown":
                v0, v1 = (
                    (bottom - 49.1) / (height - 49.1),
                    (top - 49.1) / (height - 49.1),
                )
            batches[name].face(
                [
                    vertex(*a, low),
                    vertex(*b, low),
                    vertex(*b, floor + top),
                    vertex(*a, floor + top),
                ],
                [(u, v0), (v, v0), (v, v1), (u, v1)],
            )
        previous = ring
    for cap in polygons(previous.intersection(tile)):
        surface(cap, "roof", level=floor + height)


def building_height(f, g, evidence):
    t = f["tags"]
    ht = number(
        t.get("height"),
        number(
            t.get("building:levels"),
            2 if t.get("building") in ("house", "residential") else 3,
        )
        * 3.35,
    )
    f["height_m"] = max(2, min(ht, 120))
    f["height_source"] = (
        "height"
        if "height" in t
        else "levels"
        if "building:levels" in t
        else "estimated"
    )
    row = evidence.get("osm/" + f["id"], [])
    if (
        f["height_source"] == "estimated"
        and len(row) == 9
        and abs(g.area - row[4]) < 0.12 * row[4]
    ):
        f["height_m"] = row[7]
        f["height_source"] = "USGS LiDAR"
    return f["height_m"]


def build(verify=False):
    from shops import edge_key

    fronts = json.loads((DATA / "shop-edges.json").read_text())
    inventory = json.loads((DATA / "inventory.json").read_text())
    destin = DATA / "chunks"
    destin.mkdir(exist_ok=True)
    terrain = Terrain()
    aerial = Orthophoto()
    main_x, _, main_z = json.loads((DATA / "landmarks.json").read_text())[0]["position"]
    street_trees = json.loads((DATA / "trees.json").read_text())
    evidence = json.loads(
        (REPO / "apps/web/public/realworld/capture/building-evidence.json").read_text()
    )
    items = []

    def insert(kind, g, record):
        if not g.is_empty:
            items.append((kind, g, record))

    for f in inventory["features"]:
        g = shape(f["geometry"])
        t = f["tags"]
        k = f["kind"]
        if k == "building":
            building_height(f, g, evidence)
            insert(k, g, f)
            if f["id"] in fronts:
                insert("frontage_zone", g.buffer(11), f)
        elif (
            k == "road"
            and t["highway"] not in EXCLUDE
            and t.get("indoor") != "yes"
            and t.get("tunnel") not in ("yes", "building_passage")
        ):
            walking = t["highway"] in WALK
            width = number(
                t.get("width"),
                2.1
                if walking
                else 4.2
                if t["highway"] == "service"
                else 3.15
                * number(t.get("lanes"), 1 if t.get("oneway") == "yes" else 2),
            )
            if not walking:
                width = section(t)[3]
            deck = t.get("bridge") not in (None, "no")
            kind = (
                ("bridge_" + str(max(1, int(number(t.get("layer"), 1)))))
                if deck
                else "path"
                if walking
                else "asphalt"
            )
            insert(kind, g.buffer(max(0.5, min(28, width)) / 2, quad_segs=3), f)
            if (
                not walking
                and t["highway"] in ("primary", "secondary", "tertiary")
                and section(t)[4]
                and section(t)[0] > 1
                and g.geom_type == "LineString"
                and g.length > 24
            ):
                total, forward, _, road_width, _ = section(t)
                divider_offset = (
                    road_width * (forward / total - 0.5) if total > 1 else 0.0
                )
                line = substring(g, 6, g.length - 6)
                for lateral in (divider_offset - 0.115, divider_offset + 0.115):
                    insert(
                        "paint",
                        line.offset_curve(lateral).buffer(0.055, cap_style="flat"),
                        f,
                    )
            if not walking and g.geom_type == "LineString" and g.length > 20:
                lanes = int(
                    number(t.get("lanes"), 1 if t.get("oneway") == "yes" else 2)
                )
                _, forward, _, _, two_way = section(t)
                for n in range(1, min(8, lanes)):
                    if two_way and n == forward:
                        continue
                    divider = g.offset_curve(width * (n / lanes - 0.5))
                    if divider.geom_type != "LineString":
                        continue
                    for at in np.arange(7, divider.length - 7, 9):
                        insert(
                            "lane_dash",
                            substring(
                                divider, at, min(at + 3, divider.length - 6)
                            ).buffer(0.06, cap_style="flat"),
                            f,
                        )
            if (
                t.get("footway") == "crossing"
                and g.geom_type == "LineString"
                and g.length > 1
            ):
                for dist in np.arange(0.6, g.length - 0.4, 1.25):
                    insert(
                        "crosswalk",
                        substring(g, dist, min(dist + 0.42, g.length)).buffer(
                            0.95, cap_style="flat"
                        ),
                        f,
                    )
        elif k == "tree" or t.get("natural") == "tree":
            insert("tree", g, f)
        elif (
            k == "area"
            and t.get("amenity") == "parking"
            and t.get("parking") not in {"multi-storey", "underground"}
        ):
            insert("parking", g, f)
        elif k == "area" and (
            t.get("landuse") in {"grass", "meadow"} or t.get("natural") == "grassland"
        ):
            insert("lawn", g, f)
        if (
            k == "road"
            and t.get("footway") == "sidewalk"
            and t.get("indoor") != "yes"
            and not t.get("bridge")
        ):
            insert("sidewalk_margin", g.buffer(3), f)
            insert("commercial_walk", g.buffer(8), f)
    index = STRtree([g for _, g, _ in items])
    asphalt = Image.open(
        DATA.parent / "art/phase1/material/asphalt_04_diff_1k.jpg"
    ).resize((512, 512))
    mats = {
        k: material(k, c)
        for k, c in {
            "ground": (109, 135, 86),
            "path": (188, 182, 170),
            "parking": (86, 86, 84),
            "paint": (221, 178, 66),
            "crosswalk": (222, 216, 200),
            "roof": (99, 94, 89),
            "trunk": (99, 77, 58),
            "leaves": (74, 118, 58),
        }.items()
    }
    mats["asphalt"] = material("Asphalt 04", (133, 137, 140), asphalt)
    pack = DATA.parent / "art/phase1/material"
    mats["asphalt"].normalTexture = Image.open(
        pack / "asphalt_04_nor_gl_1k.jpg"
    ).resize((256, 256))
    for mesh, recipe in [("path", "concrete"), ("crosswalk", "road_paint")]:
        folder = DATA / "materials"
        mats[mesh] = material(
            recipe,
            (240, 240, 240),
            Image.open(folder / (recipe + "_albedo.png"))
            .convert("RGB")
            .resize((128, 128)),
        )
        mats[mesh].normalTexture = (
            Image.open(folder / (recipe + "_normal.png"))
            .convert("RGB")
            .resize((128, 128))
        )
    atlas = Image.open(
        REPO / "apps/web/public/realworld/deciduous-slices.webp"
    ).convert("RGBA")
    side = atlas.width // 7
    for side_index in (0, 1):
        picture = atlas.crop(
            (6 * side, side_index * side, 7 * side, (side_index + 1) * side)
        ).resize((256, 256))
        tree_mat = material(
            "Tree Small 02 " + str(side_index), (255, 255, 255), picture
        )
        tree_mat.alphaMode = "MASK"
        tree_mat.alphaCutoff = 0.38
        mats["canopy" + str(side_index)] = tree_mat
    mats["path"] = material(
        "Jointed sidewalk slabs",
        (225, 223, 217),
        pavement(Image.open(DATA / "materials/concrete_albedo.png")),
    )
    mats["tree_well"] = material("Cast tree grate", (236, 233, 225), grate(), 0.73)
    art = DATA / "art/street-pass"
    for style in ("red", "cream", "office", "bank", "cafe"):
        mats[style] = material(
            style + " facade", (255, 255, 255), Image.open(art / (style + ".jpg"))
        )
    shared = REPO / "apps/web/public/realworld"
    brick = Image.open(shared / "reality-brick.webp").convert("RGB").resize((384, 384))
    mats["red_pier"] = material("Brick corner", (235, 219, 206), brick)
    mats["cream_pier"] = material(
        "Buff brick corner",
        (255, 248, 231),
        Image.merge("RGB", (brick.convert("L"),) * 3),
    )
    mats["parking"] = material("Weathered parking asphalt", (163, 162, 158), asphalt)
    mats["parking"].normalTexture = mats["asphalt"].normalTexture
    mats["lawn"] = material(
        "Mown grass",
        (178, 185, 141),
        Image.open(shared / "ground-grain.webp").convert("RGB").resize((256, 256)),
    )
    mats["apron"] = material(
        "Paved sidewalk margin",
        (188, 180, 169),
        Image.open(shared / "brick-pavers.webp").convert("RGB").resize((256, 256)),
    )
    mats["apron"].normalTexture = (
        Image.open(shared / "brick-pavers-normal.webp")
        .convert("RGB")
        .resize((256, 256))
    )
    mats["storefront"] = material(
        "Ground-floor glazing", (255, 255, 255), Image.open(art / "shop.jpg"), 0.56
    )
    photo = Image.open(REPO / "apps/web/public/realworld/capture/campus-facades.webp")
    for label, rect in {
        "tower_shaft": (980, 596, 2044, 1696),
        "belfry": (1555, 1728, 2044, 2044),
        "crown": (4, 1728, 1020, 2044),
        "colonnade": (4, 4, 2044, 584),
        "campus_bay": (4, 596, 474, 1696),
    }.items():
        patch = photo.crop(rect)
        patch.thumbnail((512, 512))
        mats[label] = material(label, (255, 255, 255), patch)
    mats["trim"] = material("Limestone sill", (186, 171, 147))
    mats["lane_dash"] = mats["crosswalk"]
    for i, brick in enumerate(
        [(149, 85, 63), (159, 143, 117), (166, 109, 76), (114, 99, 84), (177, 158, 132)]
    ):
        mats[str(i)] = material(
            "Masonry " + str(i),
            (255, 255, 255),
            facade(brick, (72, 90 + i * 3, 99 + i * 3), i),
        )
    catalog = {}
    minx, miny, maxx, maxy = CLIP.bounds
    for ix in range(math.floor(minx / CELL), math.ceil(maxx / CELL)):
        for iy in range(math.floor(miny / CELL), math.ceil(maxy / CELL)):
            x0, y0 = ix * CELL, iy * CELL
            mats["ground"] = material(
                "NAIP terrain and roofs", (255, 255, 255), aerial.tile(x0, y0, CELL)
            )
            tile = box(x0, y0, x0 + CELL, y0 + CELL)
            batches = defaultdict(Batch)
            ids = set()
            groups = defaultdict(list)

            def vertex(x, y, h):
                return [x - x0, h - BASE, -(y - y0)]

            def surface(poly, mat, offset=0, level=None):
                tris = constrained_delaunay_triangles(poly)
                for tri in get_parts(tris):
                    pts = np.array(orient(tri, sign=1).exterior.coords)[:3]
                    h = (
                        terrain(pts[:, 0], pts[:, 1]) + offset
                        if level is None
                        else [level(x, y) for x, y in pts]
                        if callable(level)
                        else [level] * 3
                    )
                    uv = (
                        (pts - [x0, y0]) / CELL
                        if mat in ("ground", "roof")
                        else pts
                        / (2.9 if mat == "path" else 1.87 if mat == "apron" else 5)
                    )
                    batches[mat].face(
                        [vertex(x, y, z) for (x, y), z in zip(pts, h)], uv
                    )

            for j in sorted(index.query(tile, predicate="intersects")):
                kind, g, f = items[j]
                ids.add(f["id"])
                if kind == "building":
                    centroid = g.representative_point()
                    roof = float(terrain(centroid.x, centroid.y)) + f["height_m"]
                    m = str(
                        int(hashlib.sha256(f["id"].encode()).hexdigest()[:6], 16) % 5
                    )
                    name = f["tags"].get("name", "")
                    angell = name == "Angell Hall"
                    if name == "Burton Memorial Tower":
                        burton_tower(
                            g,
                            tile,
                            float(terrain(centroid.x, centroid.y)),
                            terrain,
                            vertex,
                            surface,
                            batches,
                        )
                        continue
                    residential = f["tags"].get("building") in (
                        "house",
                        "detached",
                        "bungalow",
                    ) and f["tags"].get("roof:shape", "gabled") not in (
                        "flat",
                        "terrace",
                    )
                    if not residential and not angell:
                        m = (
                            "office"
                            if f["height_m"] >= 23
                            and f["tags"].get("building")
                            in {"office", "commercial", "yes"}
                            else ("cream" if int(m) in {1, 4} else "red")
                        )
                    wall_fronts = fronts.get(f["id"], {})
                    roof_parts = list(polygons(g.intersection(tile)))

                    def roof_height(x, y):
                        return roof

                    if residential:
                        rect = np.asarray(g.minimum_rotated_rectangle.exterior.coords)[
                            :4
                        ]
                        sides = np.roll(rect, -1, axis=0) - rect
                        shortest = sides[np.argmin(np.linalg.norm(sides, axis=1))]
                        span = np.linalg.norm(shortest)
                        axis = shortest / max(span, 0.01)
                        middle = rect.mean(axis=0)
                        along = np.array([-axis[1], axis[0]]) * 1000
                        ridge = LineString([middle - along, middle + along])

                        def roof_height(x, y):
                            return roof + min(3.5, span * 0.32) * max(
                                0,
                                1
                                - 2
                                * abs(np.dot(np.array([x, y]) - middle, axis))
                                / max(0.01, span),
                            )

                        roof_parts = [
                            piece
                            for pg in roof_parts
                            for piece in polygons(split(pg, ridge))
                        ]
                    for pg in roof_parts:
                        if pg.area > 0.01:
                            surface(pg, "roof", level=roof_height)
                    for pg in polygons(g):
                        pg = orient(pg, sign=1)
                        for ring in (pg.exterior, *pg.interiors):
                            coords = list(ring.coords)
                            for a, b in zip(coords, coords[1:]):
                                edge = (a, b)
                                commercial = wall_fronts.get(edge_key(a, b))
                                seg = LineString([a, b]).intersection(tile)
                                if seg.geom_type != "LineString" or seg.length < 0.3:
                                    continue
                                a, b = seg.coords
                                z = float(min(terrain(*a), terrain(*b))) - 0.4
                                if angell:
                                    m = "campus_bay"
                                    if (
                                        abs(a[0] - b[0]) < 2
                                        and abs(a[0] - g.bounds[0]) < 3
                                        and seg.length > 1
                                    ):
                                        batches["colonnade"].face(
                                            [
                                                vertex(*a, roof - 2.6),
                                                vertex(*b, roof - 2.6),
                                                vertex(*b, roof),
                                                vertex(*a, roof),
                                            ],
                                            [(0, 0), (1, 0), (1, 1), (0, 1)],
                                        )
                                        batches[m].face(
                                            [
                                                vertex(*a, z),
                                                vertex(*b, z),
                                                vertex(*b, roof - 2.6),
                                                vertex(*a, roof - 2.6),
                                            ],
                                            [
                                                (0, 0),
                                                (max(1, round(seg.length / 4)), 0),
                                                (max(1, round(seg.length / 4)), 1),
                                                (0, 1),
                                            ],
                                        )
                                        continue
                                if commercial and roof - z > 5:
                                    top = z + 3.4
                                    bays = max(1, round(seg.length / 5.8))
                                    batches[commercial].face(
                                        [
                                            vertex(*a, z),
                                            vertex(*b, z),
                                            vertex(*b, top),
                                            vertex(*a, top),
                                        ],
                                        [(0, 0), (bays, 0), (bays, 1), (0, 1)],
                                    )
                                    z = top
                                repeat = max(
                                    1, round(seg.length / (4.2 if angell else 6.7))
                                )
                                floors = max(
                                    1, round((roof - z) / (9.0 if angell else 3.4))
                                )
                                if residential:
                                    coords = [a, b]
                                    cut = seg.intersection(ridge)
                                    if (
                                        cut.geom_type == "Point"
                                        and 0.01 < seg.project(cut) < seg.length - 0.01
                                    ):
                                        coords.insert(1, cut.coords[0])
                                    for start, end in zip(coords, coords[1:]):
                                        batches[m].face(
                                            [
                                                vertex(*start, z),
                                                vertex(*end, z),
                                                vertex(*end, roof_height(*end)),
                                                vertex(*start, roof_height(*start)),
                                            ],
                                            [
                                                (0, 0),
                                                (
                                                    max(
                                                        1,
                                                        round(
                                                            math.dist(start, end) / 4
                                                        ),
                                                    ),
                                                    0,
                                                ),
                                                (
                                                    max(
                                                        1,
                                                        round(
                                                            math.dist(start, end) / 4
                                                        ),
                                                    ),
                                                    floors,
                                                ),
                                                (0, floors),
                                            ],
                                        )
                                    continue
                                if m in {"red", "cream", "office"}:
                                    narrow = math.dist(*edge) < 3 and m != "office"
                                    upper_wall(
                                        edge,
                                        seg,
                                        z,
                                        roof,
                                        floors,
                                        m + "_pier" if narrow else m,
                                        not narrow
                                        and m != "office"
                                        and f["id"] in fronts
                                        and abs(centroid.x - main_x) < 100
                                        and abs(centroid.y + main_z) < 200,
                                        vertex,
                                        batches,
                                    )
                                else:
                                    batches[m].face(
                                        [
                                            vertex(*a, z),
                                            vertex(*b, z),
                                            vertex(*b, roof),
                                            vertex(*a, roof),
                                        ],
                                        [
                                            (0, 0),
                                            (repeat, 0),
                                            (repeat, floors),
                                            (0, floors),
                                        ],
                                    )
                elif (
                    kind == "tree"
                    and g.geom_type == "Point"
                    and x0 <= g.x < x0 + CELL
                    and y0 <= g.y < y0 + CELL
                ):
                    x, y = g.x, g.y
                    h = float(terrain(x, y))
                    seed = int(hashlib.sha256(f["id"].encode()).hexdigest()[:6], 16)
                    radius = 1.8 + seed % 21 / 10
                    angle = (seed % 360) * math.pi / 180
                    for axis in (0, 1):
                        theta = angle + axis * math.pi / 2
                        dx, dy = radius * math.cos(theta), radius * math.sin(theta)
                        batches["canopy" + str(axis)].face(
                            [
                                vertex(x - dx, y - dy, h),
                                vertex(x + dx, y + dy, h),
                                vertex(x + dx, y + dy, h + 2 * radius),
                                vertex(x - dx, y - dy, h + 2 * radius),
                            ],
                            [(0, 0), (1, 0), (1, 1), (0, 1)],
                        )
                elif kind != "tree":
                    groups[kind].append(g.intersection(tile))
            # Partition surfaces before triangulation so intersections share one road surface.
            road = unary_union(groups["asphalt"])
            paths = unary_union(groups["path"]).difference(road)
            parking = unary_union(groups["parking"]).difference(road.union(paths))
            lawn = unary_union(groups["lawn"]).difference(
                unary_union([road, paths, parking])
            )
            apron = (
                unary_union(groups["sidewalk_margin"])
                .union(
                    unary_union(groups["commercial_walk"]).intersection(
                        unary_union(groups["frontage_zone"])
                    )
                )
                .intersection(tile)
                .difference(unary_union([road, paths, parking, lawn]))
            )
            paved = paths.union(apron)
            for tx, _, tz, _, _ in street_trees.get(f"{ix}_{iy}", []):
                x, y = x0 + tx, y0 - tz
                if not paved.covers(box(x - 0.73, y - 0.73, x + 0.73, y + 0.73)):
                    continue
                points = [
                    (x - 0.73, y - 0.73),
                    (x + 0.73, y - 0.73),
                    (x + 0.73, y + 0.73),
                    (x - 0.73, y + 0.73),
                ]
                batches["tree_well"].face(
                    [vertex(a, b, float(terrain(a, b)) + 0.306) for a, b in points],
                    [(0, 0), (1, 0), (1, 1), (0, 1)],
                )
            fields = [
                ("apron", apron, 0.278),
                ("lawn", lawn, 0.045),
                ("ground", tile, 0),
                ("parking", parking, 0.065),
                ("path", paths, 0.29),
                ("asphalt", road, 0.17),
                ("paint", unary_union(groups["paint"]).intersection(road), 0.20),
                (
                    "crosswalk",
                    unary_union(groups["crosswalk"]).intersection(road),
                    0.22,
                ),
            ]
            fields.append(
                (
                    "lane_dash",
                    unary_union(groups["lane_dash"]).intersection(road),
                    0.215,
                )
            )
            for label, deck in groups.items():
                if label.startswith("bridge_"):
                    fields.append(
                        ("path", unary_union(deck), 4.2 * int(label.split("_")[1]))
                    )
            for mat, g, offset in fields:
                if g.is_empty:
                    continue
                # Shared grid limits divergence between sloped terrain and elevated surfaces.
                for cx in range(0, CELL, 10):
                    for cy in range(0, CELL, 10):
                        cell = box(x0 + cx, y0 + cy, x0 + cx + 10, y0 + cy + 10)
                        if g.intersects(cell):
                            for pg in polygons(g.intersection(cell)):
                                if pg.area > 1e-5:
                                    surface(pg, mat, offset)
            if batches["asphalt"].faces:
                road_triangles = np.asarray(batches["asphalt"].vertices)[
                    batches["asphalt"].faces
                ]
                for label in ("paint", "crosswalk", "lane_dash"):
                    conform_paint(batches[label], road_triangles)
            scene = trimesh.Scene()
            for mat, batch in batches.items():
                if batch.faces:
                    scene.add_geometry(
                        batch.mesh(mats["ground"] if mat == "roof" else mats[mat]),
                        node_name=mat,
                        geom_name=mat,
                    )
            key = f"{ix}_{iy}"
            path = destin / (key + ".glb")
            encoded = scene.export(file_type="glb")
            if verify:
                if path.read_bytes() != encoded:
                    raise ValueError(f"Non-reproducible mesh {key}")
            else:
                staging = path.with_suffix(".partial")
                staging.write_bytes(encoded)
                staging.replace(path)
            catalog[key] = dict(
                origin=[x0, y0],
                file=path.name,
                bytes=path.stat().st_size,
                sha256=digest(path),
                entities=sorted(ids),
            )
    if verify:
        print("Reproduced all", len(catalog), "source GLBs byte for byte")
        return
    (DATA / "world-build.json").write_text(
        json.dumps(
            dict(
                version=1,
                origin=inventory["origin"],
                crs=inventory["crs"],
                cell=CELL,
                chunks=catalog,
            ),
            separators=(",", ":"),
        )
    )
    print(len(catalog), "tiles", sum(c["bytes"] for c in catalog.values()), "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", action="store_true")
    build(parser.parse_args().verify)
