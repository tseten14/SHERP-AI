"""Associate mapped shops with visible exterior walls before chunk clipping."""

from collections import defaultdict
import json
import math

from shapely import STRtree
from shapely.geometry import LineString, Point, shape
from shapely.geometry.polygon import orient
from build import polygons
from geography import DATA, Terrain


def commercial(tags):
    return "shop" in tags or tags.get("amenity") in {
        "bank",
        "bar",
        "cafe",
        "fast_food",
        "ice_cream",
        "pub",
        "restaurant",
        "pharmacy",
    }


def shop_style(tags):
    if tags.get("amenity") == "bank" or tags.get("building") == "office":
        return "bank"
    if tags.get("amenity") in {
        "bar",
        "cafe",
        "fast_food",
        "ice_cream",
        "pub",
        "restaurant",
    }:
        return "cafe"
    return "storefront"


def edge_key(a, b):
    return "|".join(sorted(f"{p[0]:.3f},{p[1]:.3f}" for p in (a, b)))


def prepare():
    features = json.loads((DATA / "inventory.json").read_text())["features"]
    buildings = [(f, shape(f["geometry"])) for f in features if f["kind"] == "building"]
    footprints = STRtree([g for _, g in buildings])
    walks = [
        shape(f["geometry"])
        for f in features
        if f["kind"] == "road"
        and (
            f["tags"].get("footway") == "sidewalk"
            or f["tags"].get("highway") == "pedestrian"
        )
    ]
    paths = STRtree(walks)
    names = defaultdict(list)
    for f in features:
        if f["kind"] != "point" or not commercial(f["tags"]):
            continue
        point = shape(f["geometry"])
        matches = footprints.query(point, predicate="intersects")
        if len(matches) == 1:
            names[int(matches[0])].append((f["tags"], point))
    terrain = Terrain()
    edges, signs = {}, defaultdict(list)
    for i, (f, footprint) in enumerate(buildings):
        tags = f["tags"]
        if (
            i not in names
            and not commercial(tags)
            and tags.get("building")
            not in {"retail", "commercial", "mixed_use", "office"}
        ):
            continue
        fronts = []
        for pg in polygons(footprint):
            ring = list(orient(pg, 1).exterior.coords)
            for a, b in zip(ring, ring[1:]):
                line = LineString([a, b])
                if line.length < 3:
                    continue
                dx, dy = (b[0] - a[0]) / line.length, (b[1] - a[1]) / line.length
                mid = line.interpolate(0.5, normalized=True)
                probe = Point(mid.x + dy * 0.75, mid.y - dx * 0.75)
                walk = walks[paths.nearest(probe)]
                if (
                    footprints.query(probe, predicate="intersects").size
                    or walk.distance(probe) > 12
                    or walk.distance(mid) < walk.distance(probe)
                ):
                    continue
                fronts.append((line, dx, dy))
        if not fronts:
            continue
        edges[f["id"]] = {
            edge_key(*line.coords): shop_style(
                min(names[i], key=lambda pair: line.distance(pair[1]))[0]
                if names[i]
                else tags
            )
            for line, _, _ in fronts
        }
        occupied = []
        tenants = names[i] or [(tags, footprint.representative_point())]
        for tenant, point in tenants:
            name = tenant.get("name")
            if not name:
                continue
            line, dx, dy = min(fronts, key=lambda front: front[0].distance(point))
            width = min(line.length - 0.3, 6, max(1.7, len(name) * 0.22))
            if width < 1.7:
                continue
            at = min(line.length - width / 2, max(width / 2, line.project(point)))
            mid = line.interpolate(at)
            if any(
                mid.distance(other) < (width + w) / 2 + 0.2 for other, w in occupied
            ):
                continue
            occupied.append((mid, width))
            x, y = mid.x + 0.22 * dy, mid.y - 0.22 * dx
            ix, iy = math.floor(x / 160), math.floor(y / 160)
            signs[f"{ix}_{iy}"].append(
                dict(
                    text=name,
                    width=width,
                    yaw=math.atan2(dy, dx),
                    position=[
                        x - ix * 160,
                        float(terrain(mid.x, mid.y)) - 240 + 3.73,
                        iy * 160 - y,
                    ],
                )
            )
    for file, value in (("shop-edges", edges), ("shop-signs", signs)):
        (DATA / (file + ".json")).write_text(json.dumps(value, separators=(",", ":")))
    print(
        len(edges),
        "street-facing commercial buildings and",
        sum(map(len, signs.values())),
        "mapped names",
    )
