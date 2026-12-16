"""Convert the local Driving archive and original pilot into the city-wide native source set.

Run with the world Python and the repository's installed Node dependencies. The output
directory must contain raw/boundary.geojson (Census 2025 Ann Arbor place). No downloads.
"""

import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import xml.etree.ElementTree as ET

import shapely as geo
from shapely.geometry import shape, mapping

from geography import CLIP, INVERSE, ORIGIN, REPO, digest, xy
import lanes
from network import SKIP, WALK


ARCHIVE = REPO / "apps/web/map-data/ann-arbor-driving-2026-12-07.mbtiles"
BUFFER = 220
# Use the existing JS MVT decoder. Keep tile boundaries to remove overlapping tile padding.
DECODE = """
import {DatabaseSync} from 'node:sqlite';
import {gunzipSync} from 'node:zlib';
import {PbfReader} from 'pbf';
import {VectorTile} from '@mapbox/vector-tile';
const db = new DatabaseSync(process.argv[1], { readOnly: true });
const lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2*y/65536))) * 180 / Math.PI;
const lon = x => x * 360 / 65536 - 180;
for (const row of db.prepare(`select tile_column x,65535-tile_row y,tile_data from tiles
                            where zoom_level=16 order by tile_column,tile_row`).iterate()) {
    const {x,y} = row;
    const bounds = [lon(x),lat(y+1),lon(x+1),lat(y)];
    const layer = new VectorTile(new PbfReader(gunzipSync(row.tile_data))).layers.objects;
    for (let i=0;i<(layer?.length || 0);i++) {
        const f=layer.feature(i), p=f.properties;
        if (f.type===1 || p.drive || p.outline_only) continue;
        if (f.type===2 && p.class!=='ground' && p.class!=='waterways') continue;
        if (!['ground','waterways','greenery','buildings','transit','landuse','recreation'].includes(p.class)) continue;
        const g=f.toGeoJSON(x,y,16).geometry;
        console.log(JSON.stringify([bounds,p,g]));
    }
}
db.close();
"""


def project(g):
    return geo.transform(g, xy, interleaved=False)


def polygons_or_lines(geom, dimension):
    if geo.get_dimensions(geom) < dimension:
        return None
    if geom.geom_type == "GeometryCollection":
        parts = [part for part in geom.geoms if geo.get_dimensions(part) == dimension]
        return geo.union_all(parts) if parts else None
    return geom


def tiles(archive, skip):
    fragments = defaultdict(list)
    properties = {}
    with subprocess.Popen(
        ["node", "--input-type=module", "-e", DECODE, str(archive)],
        cwd=REPO,
        stdout=subprocess.PIPE,
    ) as proc:
        for line in proc.stdout:
            bounds, p, g = json.loads(line)
            fid = p["id"].removeprefix("osm/")
            if fid in skip:
                continue
            properties[fid] = p
            fragments[fid].append((bounds, g))
        if proc.wait():
            raise ValueError("Local vector tile decoder failed")
    for fid, parts in fragments.items():
        p = properties[fid]
        line = "LineString" in parts[0][1]["type"]
        sub = p["subclass"]
        tags = json.loads(p["tags"])
        if line and p["class"] == "waterways":
            kind = "waterway"
            tags["waterway"] = sub
        elif line:
            if sub not in WALK | {
                "sidewalk",
                "crossing",
                "link",
                "access_aisle",
                "traffic_island",
                "informal",
                "service",
                "residential",
                "track",
                "unclassified",
            }:
                continue
            kind = "road"
            if sub in {
                "sidewalk",
                "crossing",
                "link",
                "access_aisle",
                "traffic_island",
                "informal",
            }:
                tags["footway"] = sub
                sub = "footway"
            tags["highway"] = sub
            if sub not in WALK:
                tags.setdefault("access", "private")
        elif p["class"] == "buildings":
            kind = "building"
            tags.setdefault("building", sub)
        else:
            kind = "area"
            if sub in {"water", "wood", "scrub"}:
                tags["natural"] = sub
            elif (
                sub
                in {
                    "park",
                    "playground",
                    "garden",
                    "pitch",
                    "nature_reserve",
                    "recreation_ground",
                }
                or p["class"] == "recreation"
            ):
                tags["leisure"] = sub
            elif sub in {"school", "college", "university"} or p["class"] == "transit":
                tags["amenity"] = sub
            else:
                tags["landuse"] = sub
        if len(parts) == 1:
            g = project(shape(parts[0][1]))
        else:
            pieces = []
            for bounds, geometry in parts:
                fragment = geo.clip_by_rect(shape(geometry), *bounds)
                if not fragment.is_empty:
                    pieces.append(geo.make_valid(project(fragment)))
            g = geo.union_all(pieces, grid_size=0.01)
            if line:
                g = geo.line_merge(g)
        yield fid, kind, g, tags


def positions(coords):
    # Canonical keys retain distinct points in the full-precision drive inventory.
    return [(round(x, 4), round(y, 4)) for x, y in coords]


def collect(db, archive, pilot, clip):
    features = {}
    ids = {}
    paths = {}

    def add(fid, kind, g, tags):
        if fid in features or not clip.intersects(g):
            return
        if not g.is_valid:
            g = geo.make_valid(g)
        if not clip.covers(g):
            g = g.intersection(clip)
        if kind in ("building", "area", "road", "waterway"):
            g = polygons_or_lines(g, 2 if kind in {"building", "area"} else 1)
        if g is None or g.is_empty:
            return
        if kind == "road":
            paths[fid] = g
        features[fid] = dict(id=fid, kind=kind, geometry=mapping(g), tags=tags)

    # Preserve downtown road node identities, geometry and lane tags. Re-read unclipped
    # lines so the city network joins continuously across the pilot's former boundary.
    original = json.loads((pilot / "inventory.json").read_text())
    raw = pilot / "raw/osm.xml"
    if digest(raw) != original["sha256"] or tuple(original["origin"]) != ORIGIN:
        raise ValueError("Pilot source digest or projected origin mismatch")
    source = ET.parse(raw)
    nodes = {
        n.get("id"): xy(float(n.get("lon")), float(n.get("lat")))
        for n in source.findall("node")
    }
    ids.update(zip(positions(nodes.values()), nodes))
    for f in original["features"]:
        fid, kind = f["id"], f["kind"]
        g = shape(f["geometry"])
        if kind == "road":
            g = geo.LineString([nodes[i] for i in f["node_ids"]])
        elif kind in {"building", "area"} and not CLIP.buffer(-0.001).covers(g):
            continue
        add(fid, kind, g, f["tags"])
    print("Pilot", len(features), flush=True)

    sql = """SELECT id, class, subclass, feature FROM objects WHERE drive=1 OR
       class IN ('traffic','furniture') OR (class='greenery' AND subclass='tree') ORDER BY id"""
    for fid, kind, sub, raw_feature in db.execute(sql):
        fid = fid.removeprefix("osm/")
        if fid in features:
            continue
        f = json.loads(raw_feature)
        p = f["properties"]
        tags = json.loads(p.get("tags", "{}"))
        if p.get("name"):
            tags["name"] = p["name"]
        if f["geometry"]["type"] == "LineString":
            g = project(shape(f["geometry"]))
            tags["highway"] = sub
            add(fid, "road", g, tags)
        elif f["geometry"]["type"] == "Point":
            point = xy(*f["geometry"]["coordinates"][:2])
            if kind == "traffic":
                ids[positions([point])[0]] = fid.removeprefix("node/")
                tags["highway"] = sub
            elif kind == "furniture":
                tags["highway" if sub == "street_lamp" else "amenity"] = sub
            else:
                tags["type"] = "tree"
            add(fid, "tree" if kind == "greenery" else "point", geo.Point(point), tags)
    print("Full-precision inventory", len(features), flush=True)
    for fid, kind, g, tags in tiles(archive, features):
        add(fid, kind, g, tags)
    return features, paths, ids, original["restrictions"]


def restrictions(manifest, paths, ids, original):
    by_id = {r["id"]: r for r in original}
    for rid, rule, members in manifest["restrictions"]:
        if str(rid) in by_id:
            continue
        refs = [
            dict(
                type={"n": "node", "w": "way", "r": "relation"}[t],
                ref=str(i),
                role=role,
            )
            for t, i, role in members
        ]
        ways = ["way/" + m["ref"] for m in refs if m["role"] in ("from", "to")]
        if not ways or not all(w in paths for w in ways):
            continue
        via = [m["ref"] for m in refs if m["type"] == "node" and m["role"] == "via"]
        if len(via) == 1 and len(ways) == 2:
            common = set(positions(geo.get_coordinates(paths[ways[0]]))) & set(
                positions(geo.get_coordinates(paths[ways[1]]))
            )
            if len(common) == 1:
                ids.setdefault(common.pop(), via[0])
        by_id[str(rid)] = dict(
            id=str(rid), members=refs, tags={"type": "restriction", "restriction": rule}
        )
    return list(by_id.values())


def graph(features, paths, ids, rules):
    # Archive roads retain shared OSM vertices, but most ordinary node IDs were
    # stripped. Join identical vertices only. Never split a grade-separated crossing.
    nodes, edges, chunks = {}, [], defaultdict(list)
    for fid, g in paths.items():
        tags = features[fid]["tags"]
        h = tags["highway"]
        if h in SKIP or tags.get("access") == "private" or tags.get("area") == "yes":
            continue
        walk = h in WALK or tags.get("motor_vehicle") == "no"
        one = (
            tags.get("oneway:foot")
            if walk
            else tags.get(
                "oneway", "yes" if tags.get("junction") == "roundabout" else "no"
            )
        )
        for line in geo.get_parts(g):
            coords = list(line.coords)
            refs = [ids.setdefault(p, f"v{len(ids)}") for p in positions(coords)]
            for a, b, (x, y), (u, v) in zip(refs, refs[1:], coords, coords[1:]):
                length = math.hypot(x - u, y - v)
                if a == b or length < 0.01:
                    continue
                nodes[a] = (x, y)
                nodes[b] = (u, v)
                eid = len(edges)
                edges.append(
                    dict(
                        source=fid,
                        a=a,
                        b=b,
                        mode="walk" if walk else "motor",
                        forward=one != "-1",
                        reverse=one not in ("yes", "1", "true"),
                        length_m=round(length, 3),
                        crossing=tags.get("footway") == "crossing",
                        bridge=tags.get("bridge"),
                        layer=tags.get("layer", "0"),
                        lanes=tags.get("lanes"),
                        maxspeed=tags.get("maxspeed"),
                    )
                )
                ix, iy = math.floor(x / 160), math.floor(y / 160)
                jx, jy = math.floor(u / 160), math.floor(v / 160)
                for cx in range(min(ix, jx), max(ix, jx) + 1):
                    for cy in range(min(iy, jy), max(iy, jy) + 1):
                        if (cx, cy) in ((ix, iy), (jx, jy)) or geo.LineString(
                            [(x, y), (u, v)]
                        ).intersects(
                            geo.box(cx * 160, cy * 160, (cx + 1) * 160, (cy + 1) * 160)
                        ):
                            chunks[f"{cx}_{cy}"].append(eid)
    return dict(nodes=nodes, edges=edges, chunks=chunks, restrictions=rules)


def write(path, obj):
    path.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False))


def prepare_routes(temp, network, inventory):
    # Keep mapped segments and stable edge IDs for geometry and crossings. Disable
    # simulated through traffic in both directions on explicitly restricted ways.
    excluded = {
        f["id"]
        for f in inventory["features"]
        if f["kind"] == "road"
        and any(
            f["tags"].get(k) in ("private", "no")
            for k in ("access", "vehicle", "motor_vehicle")
        )
    }
    for edge in network["edges"]:
        if edge["mode"] == "motor" and edge["source"] in excluded:
            edge["forward"] = edge["reverse"] = False
    write(temp / "inventory.json", inventory)
    # Omit redundant per-cell lane copies. The city compiler streams its own format.
    write(temp / "network.json", dict(network, chunks={}))
    prior = lanes.DATA
    try:
        lanes.DATA = temp
        lanes.prepare()
    finally:
        lanes.DATA = prior
    write(temp / "network.json", network)


def run(pilot, output, archive):
    if pilot.resolve() == output.resolve():
        raise ValueError("Supply a full-city directory separate from the pilot")
    boundary = output / "raw/boundary.geojson"
    city = project(
        geo.union_all(
            [shape(f["geometry"]) for f in json.loads(boundary.read_text())["features"]]
        )
    )
    clip = city.buffer(BUFFER)
    geo.prepare(clip)
    bounds = geo.transform(
        clip,
        lambda x, y: INVERSE.transform(x + ORIGIN[0], y + ORIGIN[1]),
        interleaved=False,
    ).bounds
    with sqlite3.connect(archive.resolve().as_uri() + "?mode=ro", uri=True) as db:
        manifest = json.loads(
            db.execute("select manifest from city_metadata").fetchone()[0]
        )
        if not geo.box(*manifest["bounds"]).covers(geo.box(*bounds)):
            raise ValueError("Archive does not cover buffered city")
        features, paths, ids, original = collect(db, archive, pilot, clip)
    print("Feature counts", Counter(f["kind"] for f in features.values()), flush=True)
    rules = restrictions(manifest, paths, ids, original)
    network = graph(features, paths, ids, rules)
    print(
        len(network["nodes"]),
        "nodes",
        len(network["edges"]),
        "edges",
        len(rules),
        "turn restrictions",
        flush=True,
    )
    inventory = dict(
        source=archive.name,
        sha256=digest(archive),
        boundary_sha256=digest(boundary),
        pilot_sha256=digest(pilot / "inventory.json"),
        buffer_m=BUFFER,
        bounds=bounds,
        origin=ORIGIN,
        crs="EPSG:32617",
        features=list(features.values()),
        restrictions=rules,
    )
    with tempfile.TemporaryDirectory(dir=output, prefix="city-sources-") as folder:
        temp = Path(folder)
        prepare_routes(temp, network, inventory)
        for name in ("inventory.json", "network.json", "lanes.json"):
            (temp / name).replace(output / name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--archive", type=Path, default=ARCHIVE)
    args = parser.parse_args()
    run(args.pilot, args.output, args.archive)
