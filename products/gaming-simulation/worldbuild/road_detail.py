"""Bake curb faces and approach markings from the source street geometry and tags."""

from collections import defaultdict
import json
import numpy as np
import trimesh
from shapely import constrained_delaunay_triangles, get_parts, segmentize
from shapely.geometry import LineString, Polygon, box, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union
from build import BASE, CELL, EXCLUDE, WALK, Batch, material, number, polygons
from geography import DATA, Terrain
from road_surface import conform_paint
from lane_width import section, right_offset
from markings import stop_span, surface


def lines(g):
    if g.geom_type == "LineString":
        yield g
    elif hasattr(g, "geoms"):
        for child in g.geoms:
            yield from lines(child)


def prepare():
    fs = json.loads((DATA / "inventory.json").read_text())["features"]
    network = json.loads((DATA / "network.json").read_text())
    tags = {f["id"]: f["tags"] for f in fs}
    batches = defaultdict(lambda: defaultdict(Batch))
    counts = defaultdict(int)
    terrain = Terrain()
    roads = []
    walks = []
    openings = []
    paint = []
    for f in fs:
        if f["kind"] != "road":
            continue
        t = f["tags"]
        h = t["highway"]
        g = shape(f["geometry"])
        if (
            t.get("bridge")
            or t.get("tunnel")
            or t.get("indoor") == "yes"
            or h in EXCLUDE
        ):
            continue
        if t.get("footway") == "sidewalk":
            walks.append(g.buffer(5))
        if t.get("footway") == "crossing":
            openings.append(g.buffer(1.8))
        if h in WALK:
            continue
        width = section(t)[3]
        roads.append(g.buffer(width / 2, quad_segs=3))
        if h == "service":
            openings.append(g.buffer(width / 2 + 0.3))
        if g.geom_type != "LineString" or g.length < 22:
            continue
        for direction, field in [
            (1, "turn:lanes:forward"),
            (-1, "turn:lanes:backward"),
            (1, "turn:lanes"),
        ]:
            if field not in t or (field == "turn:lanes" and t.get("oneway") != "yes"):
                continue
            values = t[field].split("|")
            path = g if direction == 1 else LineString(list(g.coords)[::-1])
            p = path.interpolate(path.length - 11)
            q = path.interpolate(path.length - 10)
            delta = np.array([q.x - p.x, q.y - p.y])
            length = np.linalg.norm(delta)
            if length < 0.01:
                continue
            heading = delta / length
            right = np.array([heading[1], -heading[0]])
            total, forward, backward, width, _ = section(t)
            directed = forward if direction == 1 else backward
            for i, token in enumerate(values):
                center = np.array([p.x, p.y]) + right * (
                    right_offset(width, total, directed, i)
                )

                def point(u, v):
                    return center + u * right + v * heading

                parts = []
                for turn in token.split(";"):
                    side = {"through": 0, "left": -1, "right": 1}.get(turn)
                    if side is None:
                        continue
                    if side == 0:
                        pts = [
                            (-0.11, -1.75),
                            (0.11, -1.75),
                            (0.11, 0.5),
                            (0.49, 0.5),
                            (0, 1.65),
                            (-0.49, 0.5),
                            (-0.11, 0.5),
                        ]
                    else:
                        pts = [
                            (-0.11, -1.75),
                            (0.11, -1.75),
                            (0.11, 0.48),
                            (0.66, 0.48),
                            (0.66, 0.13),
                            (1.27, 0.65),
                            (0.66, 1.19),
                            (0.66, 0.84),
                            (-0.11, 0.84),
                        ]
                        pts = [(side * u, v) for u, v in pts]
                    parts.append(Polygon([point(u, v) for u, v in pts]))
                if parts:
                    paint.append(unary_union(parts))
                    counts["turn_arrows"] += 1
    for e in network["edges"]:
        if e["mode"] != "motor" or e["length_m"] < 3 or not surface(tags[e["source"]]):
            continue
        for direct, src, dst, enabled in [
            ("forward", e["a"], e["b"], e["forward"]),
            ("backward", e["b"], e["a"], e["reverse"]),
        ]:
            t = tags.get("node/" + dst, {})
            if not enabled or t.get("highway") != "stop":
                continue
            if t.get("direction") not in (direct, "both") and t.get("stop") != "all":
                continue
            a = np.array(network["nodes"][src])
            b = np.array(network["nodes"][dst])
            vec = (b - a) / np.linalg.norm(b - a)
            right = np.array([vec[1], -vec[0]])
            center = b - vec * 1.7
            inside, outside = stop_span(tags[e["source"]], direct)
            paint.append(
                LineString([center + inside * right, center + outside * right]).buffer(
                    0.15, cap_style="flat"
                )
            )
            counts["stop_lines"] += 1
    asphalt = unary_union(roads)
    curbs = asphalt.boundary.intersection(unary_union(walks)).difference(
        unary_union(openings)
    )
    white = unary_union(paint).intersection(asphalt)
    catalog = json.loads((DATA / "world-build.json").read_text())
    dest = DATA / "road-detail"
    dest.mkdir(exist_ok=True)
    mats = {
        "curb": material("Curb concrete", (170, 164, 151)),
        "approach": material("Approach markings", (215, 208, 188)),
    }
    for k, chunk in catalog["chunks"].items():
        x, y = chunk["origin"]
        tile = box(x, y, x + CELL, y + CELL)

        def v(p, z):
            return [p[0] - x, z - BASE, -(p[1] - y)]

        for part in lines(curbs.intersection(tile)):
            if part.length < 0.1:
                continue
            for pg in polygons(part.buffer(0.075, cap_style="flat").intersection(tile)):
                for tri in get_parts(constrained_delaunay_triangles(pg)):
                    pts = np.array(orient(tri, sign=1).exterior.coords)[:3]
                    H = terrain(pts[:, 0], pts[:, 1]) + 0.30
                    batches[k]["curb"].face([v(p, h) for p, h in zip(pts, H)], pts / 3)
            pts = list(segmentize(part, 3).coords)
            for a, b in zip(pts, pts[1:]):
                za, zb = terrain(*a), terrain(*b)
                batches[k]["curb"].face(
                    [v(a, za + 0.1), v(b, zb + 0.1), v(b, zb + 0.30), v(a, za + 0.30)],
                    [(0, 0), (1, 0), (1, 1), (0, 1)],
                )
        for pg in polygons(white.intersection(tile)):
            for tri in get_parts(constrained_delaunay_triangles(pg)):
                pts = np.array(orient(tri, sign=1).exterior.coords)[:3]
                H = terrain(pts[:, 0], pts[:, 1]) + 0.23
                batches[k]["approach"].face([v(p, h) for p, h in zip(pts, H)], pts)
        if batches[k]["approach"].faces:
            ground = trimesh.load_scene(DATA / "chunks" / (k + ".glb"), process=False)
            if "asphalt" in ground.geometry:
                conform_paint(
                    batches[k]["approach"], ground.geometry["asphalt"].triangles
                )
        scene = trimesh.Scene()
        for mat, batch in batches[k].items():
            if batch.faces:
                scene.add_geometry(batch.mesh(mats[mat]), node_name=mat, geom_name=mat)
        if scene.geometry:
            (dest / (k + ".glb")).write_bytes(scene.export(file_type="glb"))
    counts["curb_m"] = round(curbs.length, 1)
    (dest / "report.json").write_text(json.dumps(counts, indent=2))
    print(dict(counts))


if __name__ == "__main__":
    prepare()
