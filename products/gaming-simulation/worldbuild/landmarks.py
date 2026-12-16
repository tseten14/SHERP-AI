"""Frame downtown Main and the campus landmarks from mapped streets or footpaths."""

import math
import json
from shapely.geometry import shape
from shapely.ops import nearest_points
from geography import DATA, Terrain


def prepare():
    features = json.loads((DATA / "inventory.json").read_text())["features"]
    roads = [
        (f, shape(f["geometry"]))
        for f in features
        if f["kind"] == "road" and shape(f["geometry"]).geom_type == "LineString"
    ]
    named = lambda name: [(f, g) for f, g in roads if f["tags"].get("name") == name]
    ground = Terrain()
    out = []

    def add(title, source, p, q, eye=2.1, target=3.5):
        base = float(ground(p.x, p.y)) - 240 + eye
        top = float(ground(q.x, q.y)) - 240 + target
        out.append(
            dict(
                name=title,
                source=source["id"],
                position=[p.x, base, -p.y],
                yaw=math.atan2(p.x - q.x, q.y - p.y),
                pitch=math.atan2(top - base, max(1, p.distance(q))),
            )
        )

    liberty = named("East Liberty Street")
    crossing = [
        (f, g, s)
        for f, g in named("South Main Street")
        for _, other in liberty
        if g.intersects(other)
        for s in [g.intersection(other)]
        if s.geom_type == "Point"
    ]
    f, g, j = max(crossing, key=lambda t: t[1].length)
    station = g.project(j)
    p = g.interpolate(
        station + min(25, g.length * 0.45)
        if station < g.length / 2
        else station - min(25, g.length * 0.45)
    )
    add("Main Street at Liberty", f, p, j)
    for landmark, street, target in [
        ("Angell Hall", "South State Street", 12),
        ("Burton Memorial Tower", "North University Avenue", 32),
    ]:
        building = next(
            shape(f["geometry"])
            for f in features
            if f["kind"] == "building" and f["tags"].get("name") == landmark
        )
        center = building.centroid
        f, path = min(named(street), key=lambda t: t[1].distance(center))
        p, _ = nearest_points(path, center)
        add(landmark, f, p, center, target=target)
    (DATA / "landmarks.json").write_text(json.dumps(out, indent=2))


if __name__ == "__main__":
    prepare()
