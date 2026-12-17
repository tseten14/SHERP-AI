"""Place a cabinet off the roadway near mapped signals and index observed street lamps."""

import json
import math
from collections import defaultdict
import numpy as np
from scipy.ndimage import map_coordinates
from shapely import STRtree
from shapely.geometry import Point, shape
from shapely import affinity
from shapely.geometry import box
from geography import DATA


def prepare():
    inventory = json.loads((DATA / "inventory.json").read_text())["features"]
    obstacles = STRtree(
        [shape(f["geometry"]).buffer(0.5) for f in inventory if f["kind"] == "building"]
    )
    paths = [
        shape(f["geometry"])
        for f in inventory
        if f["tags"].get("footway") == "sidewalk"
        and shape(f["geometry"]).geom_type == "LineString"
    ]
    sidewalks = STRtree(paths)
    grid = json.loads((DATA / "terrain/grid.json").read_text())
    heights = np.fromfile(DATA / "terrain/terrain3d.f32", dtype="<f4").reshape(
        grid["height"], grid["width"]
    )
    out = defaultdict(list)

    def place(kind, feature, x, y, yaw, offset):
        ix, iy = math.floor(x / 160), math.floor(y / 160)
        h = map_coordinates(
            heights,
            [[(grid["north"] - y) / 4], [(x - grid["x"]) / 4]],
            order=1,
            mode="nearest",
        )[0]
        out[f"{ix}_{iy}"].append(
            dict(
                kind=kind,
                source=feature["id"],
                position=[x - ix * 160, float(h) + offset, iy * 160 - y],
                yaw=yaw,
                mast=kind == "cabinet"
                and feature["tags"].get("traffic_signals")
                not in {"pedestrian_crossing", "crossing_only"},
            )
        )

    aisles = STRtree(
        [shape(f["geometry"]).buffer(2.5) for f in inventory if f["kind"] == "road"]
    )
    parked = []
    for f in inventory:
        tags = f["tags"]
        p = shape(f["geometry"])
        if (
            f["kind"] == "area"
            and tags.get("amenity") == "parking"
            and tags.get("parking") in {"surface", "street_side", "lane"}
        ):
            rect = list(p.minimum_rotated_rectangle.exterior.coords)
            a, b = max(zip(rect, rect[1:]), key=lambda pair: math.dist(*pair))
            angle = math.atan2(b[1] - a[1], b[0] - a[0])
            along = np.array([math.cos(angle), math.sin(angle)])
            across = np.array([-along[1], along[0]])
            axis = np.array(p.representative_point().coords[0])
            span = math.ceil(
                math.hypot(p.bounds[2] - p.bounds[0], p.bounds[3] - p.bounds[1]) / 2
            )
            for row in range(-span // 9, span // 9 + 1):
                for col in range(-span // 6, span // 6 + 1):
                    if (row + 2 * col) % 4 == 1:
                        continue
                    x, y = axis + row * 9 * across + col * 6 * along
                    space = affinity.rotate(
                        box(x - 2.55, y - 1.12, x + 2.55, y + 1.12),
                        angle,
                        use_radians=True,
                    )
                    if (
                        not p.covers(space)
                        or aisles.query(space, predicate="intersects").size
                        or obstacles.query(space, predicate="intersects").size
                    ):
                        continue
                    if any(space.intersects(previous) for previous in parked):
                        continue
                    parked.append(space)
                    place(
                        "sedan" if (row + col) % 2 else "hatchback",
                        f,
                        x,
                        y,
                        angle + math.pi / 2 + (row % 2) * math.pi,
                        0.09,
                    )
            continue
        if f["kind"] != "point":
            continue
        kind = tags.get("amenity")
        if tags.get("emergency") == "fire_hydrant":
            kind = "fire_hydrant"
        highway = tags.get("highway")
        cabinet = highway == "traffic_signals"
        if cabinet:
            kind = "cabinet"
        elif highway == "street_lamp":
            kind = "street_lamp"
        elif kind not in {"bench", "waste_basket", "parking_meter", "fire_hydrant"}:
            continue
        if tags.get("indoor") == "yes" or tags.get("level", "0") != "0":
            continue
        loc = p
        if cabinet:
            path = paths[sidewalks.nearest(p)]
            q = path.interpolate(path.project(p))
            if not 2 < q.distance(p) < 19:
                continue
            distance = q.distance(p)
            loc = Point(
                q.x + 1.75 * (q.x - p.x) / distance, q.y + 1.75 * (q.y - p.y) / distance
            )
            if len(obstacles.query(loc, predicate="intersects")):
                continue
        if obstacles.query(loc, predicate="intersects").size:
            continue
        path = paths[sidewalks.nearest(loc)]
        along = path.project(loc)
        a = path.interpolate(max(0, along - 0.5))
        b = path.interpolate(min(path.length, along + 0.5))
        yaw = math.atan2(b.y - a.y, b.x - a.x)
        if cabinet:
            yaw = math.atan2(p.x - loc.x, loc.y - p.y)
        place(kind, f, loc.x, loc.y, yaw, 0.28 if path.distance(loc) < 3 else 0.08)
    (DATA / "furniture.json").write_text(json.dumps(out, indent=2))
    print(sum(map(len, out.values())), "street furniture placements")


if __name__ == "__main__":
    prepare()
