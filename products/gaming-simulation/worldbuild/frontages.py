"""Place modular near-field details on street-facing edges of mapped footprints."""

from collections import defaultdict
import hashlib
import json
import math
import numpy as np
from shapely import STRtree
from shapely.geometry import Point, shape
from shapely.geometry.polygon import orient
from build import polygons, building_height
from shops import edge_key
from portico import add as portico
from geography import DATA, REPO, Terrain


def prepare():
    fs = json.loads((DATA / "inventory.json").read_text())["features"]
    fronts = json.loads((DATA / "shop-edges.json").read_text())
    walks = [
        shape(f["geometry"])
        for f in fs
        if f["kind"] == "road"
        and (
            f["tags"].get("footway") == "sidewalk"
            or f["tags"].get("highway")
            in ("pedestrian", "residential", "primary", "secondary", "tertiary")
        )
    ]
    paths = STRtree(walks)
    evidence = json.loads(
        (REPO / "apps/web/public/realworld/capture/building-evidence.json").read_text()
    )
    buildings = [(f, shape(f["geometry"])) for f in fs if f["kind"] == "building"]
    blockers = STRtree([g for _, g in buildings])
    terrain = Terrain()
    out = defaultdict(list)
    for f, g in buildings:
        height = building_height(f, g, evidence)
        t = f["tags"]
        if t.get("name") == "Angell Hall":
            portico(g, terrain, out)
        kind = t.get("building")
        seed = int(hashlib.sha256(f["id"].encode()).hexdigest()[:8], 16)
        for pg in polygons(g):
            ring = list(orient(pg, 1).exterior.coords)
            for a, b in zip(ring, ring[1:]):
                width = math.dist(a, b)
                if width < 4:
                    continue
                dx, dy = (b[0] - a[0]) / width, (b[1] - a[1]) / width
                mid = np.mean([a, b], axis=0)
                normal = np.array([dy, -dx])
                probe = Point(mid + normal * 0.85)
                if (
                    blockers.query(probe, predicate="intersects").size
                    or walks[paths.nearest(probe)].distance(probe) > 13
                ):
                    continue
                floor = float(terrain(*mid)) - 240
                yaw = math.atan2(dy, dx)
                index = f"{math.floor(mid[0]/160)}_{math.floor(mid[1]/160)}"

                def part(key, u, h, reveal, w, height, depth):
                    x, y = mid + np.array([dx, dy]) * u + normal * reveal
                    out[index].append(
                        [
                            key,
                            round(x - math.floor(mid[0] / 160) * 160, 3),
                            round(floor + h, 3),
                            round(-y + math.floor(mid[1] / 160) * 160, 3),
                            round(yaw, 5),
                            round(w, 3),
                            height,
                            depth,
                        ]
                    )

                if kind in ("house", "detached", "bungalow"):
                    part("door", 0, 1.04, 0.045, 0.95, 2.08, 0.1)
                    part("porch", 0, 2.25, 0.44, 1.65, 0.16, 0.95)
                elif edge_key(a, b) in fronts.get(f["id"], []):
                    # Cornices and recessed downpipes follow exposed commercial edges.
                    cornice = (
                        float(terrain(*g.representative_point().coords[0]))
                        - 240
                        + height
                        - floor
                    )
                    part("stonework", 0, cornice - 0.25, 0.13, width, 0.22, 0.27)
                    part("trim", 0, cornice - 0.06, 0.20, width, 0.12, 0.38)
                    if width > 10:
                        part(
                            "metal",
                            width * 0.5 - 0.14,
                            cornice * 0.50,
                            0.095,
                            0.11,
                            round(cornice, 3),
                            0.12,
                        )
                    bays = max(1, round(width / 5.8))
                    spacing = width / bays
                    # Do not span an entire elevation with a sign rail. At
                    # a sloped shopfront it would run through the upper sash.
                    # The baked opening frames already supply vertical trim.
                    for i in range(bays):
                        u = -width / 2 + (i + 0.5) * spacing
                        # Adjacent pairs of storefronts may share a canopy.
                        # Leave room for a bare entrance and the corner pipe.
                        if bays >= 3 and (seed + i) % 4 == 0:
                            continue
                        fabric = "awning" + str((seed + i // 2) % 3)
                        depth = (0.82, 1.05, 1.22)[(seed // 3 + i // 2) % 3]
                        span = min(spacing - 0.62, spacing * 0.87)
                        drop = 0.16 if seed % 2 else 0.23
                        part(fabric, u, 3.04, depth / 2 - 0.02, span, 0.11, depth)
                        part(fabric, u, 3 - drop / 2, depth - 0.07, span, drop, 0.06)
                        part("metal", u, 3 - drop, depth - 0.07, span, 0.025, 0.065)
                elif (
                    kind in ("apartments", "residential", "dormitory")
                    and width > 9
                    and seed % 2 == 0
                ):
                    for i in range(max(1, int(width // 8))):
                        u = -width / 2 + 4 + i * 8
                        part("porch", u, 3.65, 0.52, 2.7, 0.16, 1.1)
                        part("metal", u, 4.58, 1.05, 2.7, 0.07, 0.07)
                        for offset in [-1.3, -0.65, 0, 0.65, 1.3]:
                            part("metal", u + offset, 4.12, 1.05, 0.045, 0.93, 0.045)
                elif kind in ("university", "office", "parking") and width > 9:
                    part("trim", 0, 3.55, 0.10, width, 0.23, 0.23)
    # Each sign is 22 cm in front of its source wall. Mount it directly
    # behind the board and limit the brackets to the width of the sign.
    signs = json.loads((DATA / "shop-signs.json").read_text())
    for key, entries in signs.items():
        for sign in entries:
            x, y, z = sign["position"]
            yaw = sign["yaw"]
            for side in (-1, 1):
                offset = side * sign["width"] * 0.34
                out[key].append(
                    [
                        "metal",
                        round(x + math.cos(yaw) * offset - math.sin(yaw) * 0.20, 3),
                        round(y, 3),
                        round(z - math.sin(yaw) * offset - math.cos(yaw) * 0.20, 3),
                        round(yaw, 5),
                        0.08,
                        0.17,
                        0.34,
                    ]
                )
    (DATA / "frontages.json").write_text(json.dumps(out, separators=(",", ":")))
    print(sum(map(len, out.values())), "modular facade elements")


if __name__ == "__main__":
    prepare()
