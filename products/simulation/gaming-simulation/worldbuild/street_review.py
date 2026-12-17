"""Add pedestrian-height detail cameras for the offline street art review."""

import json
import math

from shapely.geometry import Point, shape
from geography import DATA, Terrain


def prepare():
    inventory = json.loads((DATA / "inventory.json").read_text())["features"]
    signs = json.loads((DATA / "shop-signs.json").read_text())
    walks = [
        shape(f["geometry"])
        for f in inventory
        if f["kind"] == "road" and f["tags"].get("footway") == "sidewalk"
    ]
    terrain = Terrain()
    views = json.loads((DATA / "landmarks.json").read_text())
    for cell, entries in signs.items():
        ix, iy = map(int, cell.split("_"))
        for sign in entries:
            if sign["text"] != "Pretzel Bell":
                continue
            a, h, b = sign["position"]
            x, y = ix * 160 + a, iy * 160 - b
            yaw = sign["yaw"]
            desired = Point(
                x + 11 * math.sin(yaw) - 6 * math.cos(yaw),
                y - 11 * math.cos(yaw) - 6 * math.sin(yaw),
            )
            walk = min(walks, key=lambda path: path.distance(desired))
            p = walk.interpolate(walk.project(desired))
            eye = float(terrain(p.x, p.y)) - 240 + 1.72
            views.append(
                dict(
                    name="Main Street shopfront",
                    position=[p.x, eye, -p.y],
                    yaw=math.atan2(p.x - x, y - p.y),
                    pitch=math.atan2(h - eye, p.distance(Point(x, y))),
                )
            )
    furniture = json.loads((DATA / "furniture.json").read_text())
    candidates = []
    for cell, entries in furniture.items():
        ix, iy = map(int, cell.split("_"))
        for entry in entries:
            if entry["kind"] not in {"sedan", "hatchback"}:
                continue
            a, _, b = entry["position"]
            target = Point(ix * 160 + a, iy * 160 - b)
            walk = min(walks, key=lambda path: path.distance(target))
            point = walk.interpolate(walk.project(target))
            distance = point.distance(target)
            if 6 < distance < 12:
                candidates.append((target.distance(Point(-455, 207)), point, target))
    if candidates:
        _, point, target = min(candidates, key=lambda row: row[0])
        walk = min(walks, key=lambda path: path.distance(point))
        along = walk.project(point)
        point = walk.interpolate(
            along + (4 if along + 4 < walk.length else -min(4, along))
        )
        eye = float(terrain(point.x, point.y)) - 240 + 1.8
        views.append(
            dict(
                name="Downtown surface parking",
                position=[point.x, eye, -point.y],
                yaw=math.atan2(point.x - target.x, target.y - point.y),
                pitch=math.atan2(
                    float(terrain(target.x, target.y)) - 240 + 1 - eye,
                    point.distance(target),
                ),
            )
        )
    (DATA / "street-review.json").write_text(json.dumps(views, indent=2))


if __name__ == "__main__":
    prepare()
