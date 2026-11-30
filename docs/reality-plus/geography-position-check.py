"""Compare real scene anchors with local copies of the municipal data and LiDAR.

First generate scenes with geography-scene-inputs.ts. City snapshots remain
local. This tool publishes only counts, distance distributions and input hashes.
"""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

import numpy as np
from pyproj import Transformer
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.geometry import box, LineString, Point, shape
from shapely.ops import transform

utm = Transformer.from_crs(4326, 32617, always_xy=True).transform
aliases = dict(
    zip(
        "n s e w ne nw se sw st ave blvd rd ln ct dr cir pkwy pl ter trl hwy".split(),
        "north south east west northeast northwest southeast southwest street avenue boulevard road lane court drive circle parkway place terrace trail highway".split(),
    )
)
nonliving = re.compile(r"vacant|stump|removed|dead", re.I)


def street_name(value):
    return " ".join(
        aliases.get(t, t) for t in re.findall(r"[a-z0-9]+", (value or "").lower())
    )


def digest(path):
    h = sha256()
    with path.open("rb") as f:
        for part in iter(lambda: f.read(1048576), b""):
            h.update(part)
    return h.hexdigest()


def dist(values):
    if len(values) == 0:
        return None
    return dict(
        zip(
            ["p10", "median", "p90", "p95", "max"],
            np.round(np.percentile(values, [10, 50, 90, 95, 100]), 3).tolist(),
        )
    )


def parts(g):
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g] if g.length > 0 else []
    if g.geom_type in ("MultiLineString", "GeometryCollection"):
        return [k for a in g.geoms for k in parts(a)]
    return []


def bearing(g, d):
    a = g.interpolate(max(0, d - 1))
    b = g.interpolate(min(g.length, d + 1))
    angle = np.array([b.x - a.x, b.y - a.y])
    norm = np.hypot(*angle)
    return angle / norm if norm else angle


def index(rows):
    return STRtree([r[2] for r in rows])


def road_offsets(source, target, clip):
    lookup = index(target)
    qualified, delta, examined, sourced_km = 0, [], 0, 0
    lengths = Counter()
    categories = Counter()
    ids = set()
    ids_matched = set()
    for key, name, line in source:
        for piece in parts(line.intersection(clip)):
            if piece.length < 0.03:
                continue
            ids.add(key)
            n = max(1, int(np.ceil(piece.length / 20)))
            weight = piece.length / n
            for i in range(n):
                d = (i + 0.5) * weight
                p = piece.interpolate(d)
                examined += 1
                if not name:
                    lengths["unnamed"] += weight
                    categories["unnamed"] += 1
                    continue
                b = bearing(piece, d)
                options = {}
                for hit in lookup.query(p.buffer(20)):
                    other, label, geom = target[hit]
                    if label != name:
                        continue
                    od = geom.project(p)
                    separation = geom.interpolate(od).distance(p)
                    if separation > 20 or abs(np.dot(b, bearing(geom, od))) < np.cos(
                        np.deg2rad(25)
                    ):
                        continue
                    options[other] = min(separation, options.get(other, np.inf))
                opts = sorted(options.values())
                if not opts:
                    status = "noEligibleGeometricNameMatch"
                elif len(opts) > 1 and opts[1] - opts[0] < 1.5:
                    status = "ambiguous"
                else:
                    status = "matched"
                    delta.append(opts[0])
                    ids_matched.add(key)
                    qualified += 1
                lengths[status] += weight
                categories[status] += 1
    length = sum(lengths.values())
    return {
        "lines": len(ids),
        "linesWithMatch": len(ids_matched),
        "sampleCount": examined,
        "sampleOutcomes": dict(categories),
        "kilometresByOutcome": {k: round(v / 1000, 3) for k, v in lengths.items()},
        "matchedLengthPercent": round(100 * lengths["matched"] / length, 2)
        if length
        else None,
        "pointOffsetMetres": dist(delta),
    }, delta


def stable_trees(source, city_by_id, local_inventory):
    outcomes = Counter()
    offsets = []
    used = set()
    for key, name, kind, lon, lat in source:
        if kind != "ann_arbor_trees":
            continue
        serial = key.rsplit("/", 1)[-1]
        row = city_by_id.get(serial)
        if row is None:
            outcomes["objectIdAbsent"] += 1
            continue
        if nonliving.search(row[1] or ""):
            outcomes["nowVacantOrNonliving"] += 1
            continue
        if (name or "").casefold() != (row[1] or "").casefold():
            outcomes["nameChanged"] += 1
            continue
        x, y = utm(lon, lat)
        d = np.hypot(x - row[2][0], y - row[2][1])
        if d > 3:
            outcomes["objectIdFartherThan3m"] += 1
            continue
        offsets.append(d)
        used.add(serial)
        outcomes["confirmedObjectIdNameDistance"] += 1
    return {
        "archiveCityAnchors": sum(outcomes.values()),
        "outcomes": dict(outcomes),
        "offsetMetres": dist(offsets),
        "currentLiveCityTreesInWindow": len(local_inventory),
        "currentLiveCityTreesWithoutConfirmedArchiveId": len(
            {r[0] for r in local_inventory} - used
        ),
    }, offsets


def independent_trees(source, local_rows):
    osm = [t for t in source if t[2] == "osm"]
    if not osm or not local_rows:
        return {
            "osmAnchors": len(osm),
            "uniqueMatches": 0,
            "unmatched": len(osm),
            "offsetMetres": None,
        }, []
    coords = np.array([utm(t[3], t[4]) for t in osm])
    city = np.array([r[2] for r in local_rows])
    ci = cKDTree(city)
    oi = cKDTree(coords)
    distances, near = ci.query(coords, k=2)
    reverse, reverse_ix = oi.query(city, k=2)
    d = []
    for i in range(len(coords)):
        j = near[i, 0]
        if (
            distances[i, 0] > 3
            or reverse_ix[j, 0] != i
            or distances[i, 1] - distances[i, 0] < 1.5
            or reverse[j, 1] - reverse[j, 0] < 1.5
        ):
            continue
        d.append(distances[i, 0])
    return {
        "osmAnchors": len(osm),
        "uniqueMatches": len(d),
        "unmatched": len(osm) - len(d),
        "offsetMetres": dist(d),
    }, d


def main(a):
    sites = json.loads(a.scenes.read_text())
    road_source = json.loads(a.roads.read_text())["features"]
    tree_source = json.loads(a.trees.read_text())["features"]
    city_roads = []
    for f in road_source:
        p = f["properties"]
        g = transform(utm, shape(f["geometry"]))
        key = str(p.get("CENTERLINEID") or p["OBJECTID"])
        city_roads.extend((key, street_name(p.get("FULLNAME")), k) for k in parts(g))
    city_idx = index(city_roads)
    city_trees = {}
    for f in tree_source:
        p = f["properties"]
        key = str(p["OBJECTID"])
        if key in city_trees:
            raise ValueError("Ambiguous municipal tree OBJECTID")
        city_trees[key] = (key, p.get("COMMONNAME"), utm(*f["geometry"]["coordinates"]))
    tree_rows = [r for r in city_trees.values() if not nonliving.search(r[1] or "")]
    tree_index = STRtree([Point(r[2]) for r in tree_rows])
    lidar = np.load(a.surfaces)
    west, south, east, north = lidar["bounds"]
    ground = lidar["ground"]
    gap = lidar["ground_distance"]
    hh, ww = ground.shape
    canopy_bounds = json.loads((a.capture / "manifest.json").read_text())[
        "canopyBounds"
    ]
    cw, cs, ce, cn = canopy_bounds
    packed = np.fromfile(
        a.capture / "canopy.bin",
        dtype=[("u", "<u2"), ("v", "<u2"), ("height", "<u2"), ("rgb", "u1", 3)],
    )
    qx, qy = utm(
        cw + packed["u"].astype(float) / 65535 * (ce - cw),
        cn - packed["v"].astype(float) / 65535 * (cn - cs),
    )
    clouds = cKDTree(np.column_stack([qx, qy]))
    summary = defaultdict(list)
    counts = Counter()
    report = {}
    checked_crowns = {}
    for site in sites:
        if not site["untruncated"]:
            raise ValueError("Source capped at " + site["site"])
        bbox = transform(utm, box(*site["bounds"]))
        roads = [
            (r[0], street_name(r[1]), transform(utm, LineString(r[2])))
            for r in site["roads"]
            if len(r[2]) > 1
        ]
        current = [city_roads[i] for i in city_idx.query(bbox.buffer(22))]
        local = [tree_rows[i] for i in tree_index.query(bbox, predicate="covers")]
        padded = [
            tree_rows[i] for i in tree_index.query(bbox.buffer(6), predicate="covers")
        ]
        forward, fd = road_offsets(roads, current, bbox)
        reverse, rd = road_offsets(current, roads, bbox)
        maintained, td = stable_trees(site["trees"], city_trees, local)
        independent, od = independent_trees(site["trees"], padded)
        deltas = []
        direct_cells = set()
        eligible = 0
        for lon, lat, z in site["terrain"]:
            if not (west <= lon < east and south < lat <= north):
                continue
            eligible += 1
            j = int((north - lat) / (north - south) * hh)
            i = int((lon - west) / (east - west) * ww)
            if gap[j, i] != 0:
                continue
            if (i, j) in direct_cells:
                raise ValueError("Duplicate terrain sample cell")
            direct_cells.add((i, j))
            deltas.append(z - float(ground[j, i]))
        for key, name, source, lon, lat in site["trees"]:
            # 8 m guard avoids misclassifying an anchor at the capture boundary.
            if (
                not cw + 0.0001 < lon < ce - 0.0001
                or not cs + 0.000075 < lat < cn - 0.000075
                or key in checked_crowns
            ):
                continue
            xy = utm(lon, lat)
            hits = clouds.query_ball_point(xy, 3)
            checked_crowns[key] = (source, float(clouds.query(xy)[0]), len(hits))
        bits = {
            "renderRoadToMunicipal": forward,
            "municipalRoadToRender": reverse,
            "cityTreeIdentity": maintained,
            "osmTreeGeometric": independent,
            "terrain": {
                "regionalSurfaceAvailable": site["regionAvailable"],
                "samplesInSurveyExtent": eligible,
                "directGroundCells": len(deltas),
                "signedRenderingMinusLidarMetres": dist(deltas),
                "absoluteMetres": dist(np.abs(deltas)),
            },
        }
        report[site["site"]] = bits
        for k, vals in (
            ("forward", fd),
            ("reverse", rd),
            ("cityTrees", td),
            ("osmTrees", od),
            ("terrain", deltas),
        ):
            summary[k].extend(vals)
    result = {
        "archiveSha256": digest(a.archive),
        "inputsSha256": {
            p.name: digest(p)
            for p in [a.roads, a.trees, a.surfaces, a.capture / "canopy.bin"]
        },
        "municipalRoadFeatures": len(road_source),
        "municipalTreeRecords": len(tree_source),
        "liveMunicipalTreeRecords": len(tree_rows),
        "perWindow": report,
        "pooledWindowSamples": {
            k: {"count": len(v), "metres": dist(v)} for k, v in summary.items()
        },
        "terrainAbsoluteMetres": dist(np.abs(summary["terrain"])),
        "canopyIndependentSurvey": {
            key: {
                "mappedAnchors": len(vals),
                "withThreeOrMoreCandidateReturnsWithin3m": sum(
                    1 for a in vals if a[2] >= 3
                ),
                "nearestCandidateReturnMetres": dist([a[1] for a in vals]),
            }
            for key in sorted({r[0] for r in checked_crowns.values()})
            if (vals := [v for v in checked_crowns.values() if v[0] == key])
        },
    }
    a.output.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(
        "Road/trees/terrain measurement counts:",
        {k: len(v) for k, v in summary.items()},
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("scenes", "roads", "trees", "surfaces", "capture", "archive", "output"):
        parser.add_argument(key, type=Path)
    main(parser.parse_args())
