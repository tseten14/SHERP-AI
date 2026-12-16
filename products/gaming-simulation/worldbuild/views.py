"""Select QA camera positions along named mapped streets and retain source associations."""

import json
import math
from shapely.geometry import shape
from geography import DATA, Terrain


def prepare():
    fs = json.loads((DATA / "inventory.json").read_text())["features"]
    ground = Terrain()
    views = []
    for name in [
        "South Main Street",
        "East Liberty Street",
        "South State Street",
        "South University Avenue",
        "East William Street",
        "South Division Street",
        "East Washington Street",
        "Maynard Street",
        "North University Avenue",
        "South Fourth Avenue",
    ]:
        candidates = [
            f
            for f in fs
            if f["kind"] == "road"
            and f["tags"].get("name") == name
            and shape(f["geometry"]).geom_type == "LineString"
        ]
        if not candidates:
            continue
        f = max(candidates, key=lambda r: shape(r["geometry"]).length)
        g = shape(f["geometry"])
        p = g.interpolate(0.4, normalized=True)
        q = g.interpolate(min(g.length, g.length * 0.4 + 8))
        dx, dy = q.x - p.x, q.y - p.y
        views.append(
            dict(
                name=name,
                source=f["id"],
                position=[p.x, float(ground(p.x, p.y)) - 240 + 2.6, -p.y],
                yaw=math.atan2(-dx, dy),
            )
        )
    assert len(views) == 10
    (DATA / "views.json").write_text(json.dumps(views, indent=2))


if __name__ == "__main__":
    prepare()
