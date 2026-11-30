"""Compile map-scale, indexed building shells from the SHERP-AI z16 archive.

Usage: python data-pipeline/skyline.py apps/web/map-data/ann-arbor.mbtiles OUTPUT
Needs GDAL ogr2ogr, Shapely 2.1 and GEOS 3.10+. Geographic XY uses WGS84.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import subprocess
import tempfile

from shapely import constrained_delaunay_triangles, get_parts, make_valid, union_all
from shapely.geometry import shape, box
from shapely.geometry.polygon import orient

BOUNDS = (-83.767, 42.260, -83.721, 42.294)
STEP = 0.005
SCALE = 1_000_000_000


def compact(data):
    return json.dumps(data, separators=(",", ":"), allow_nan=False)


def shell(polygon, origin):
    polygon = orient(polygon, sign=1)
    positions, rings, roof, identifiers = [], [], [], {}

    def vertex(x, y):
        point = (round((x - origin[0]) * SCALE), round((y - origin[1]) * SCALE))
        if point not in identifiers:
            identifiers[point] = len(positions) // 2
            positions.extend(point)
        return identifiers[point]

    for ring in [polygon.exterior, *polygon.interiors]:
        rings.append([vertex(x, y) for x, y in list(ring.coords)[:-1]])
    for face in get_parts(constrained_delaunay_triangles(polygon)):
        corners = list(orient(face, sign=1).exterior.coords)[:-1]
        roof.extend(vertex(x, y) for x, y in corners)
    return [positions, rings, roof]


def compile_package(archive, output):
    bounds = box(*BOUNDS)
    groups, properties = defaultdict(list), {}
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "features.geojsonl"
        # Include neighbours so features bisected by source tile borders can be reunited.
        padded = bounds.buffer(0.003).bounds
        subprocess.run(["ogr2ogr", "-f", "GeoJSONSeq", str(path), str(archive),
                        "-oo", "ZOOM_LEVEL=16", "-t_srs", "EPSG:4326", "-spat_srs",
                        "EPSG:4326", "-spat", *map(str, padded), "-where",
                        "class = 'buildings' AND source = 'osm'", "-nlt", "PROMOTE_TO_MULTI",
                        "-lco", "COORDINATE_PRECISION=9"], check=True)
        for line in path.read_text().splitlines():
            f = json.loads(line.lstrip("\x1e"))
            p = f["properties"]
            groups[p["id"]].append(shape(f["geometry"]))
            properties[p["id"]] = p

    output.mkdir(parents=True, exist_ok=True)
    tiles, bases = defaultdict(list), Counter()
    for fid in sorted(groups):
        geom = union_all([make_valid(g) for g in groups[fid]])
        if geom.is_empty or not bounds.covers(geom):
            continue
        p = properties[fid]
        if p.get("outline_only") or not p.get("height_m"):
            continue
        at = geom.representative_point()
        col = math.floor((at.x - BOUNDS[0]) / STEP)
        row = math.floor((at.y - BOUNDS[1]) / STEP)
        origin = (BOUNDS[0] + col * STEP, BOUNDS[1] + row * STEP)
        polygons = [v for v in get_parts(geom) if v.geom_type == "Polygon" and v.area > 1e-13]
        if not polygons:
            continue
        basis = p.get("height_basis") or "Unspecified"
        bases[basis] += 1
        tiles[col, row].append([fid, p.get("base_m", 0), p["height_m"], basis,
                                *[shell(poly, origin) for poly in polygons]])
    manifest = {"version": 1, "bounds": BOUNDS, "step": STEP, "scale": SCALE,
                "archiveSha256": hashlib.file_digest(archive.open("rb"), "sha256").hexdigest(),
                "source": "OpenStreetMap contributors", "license": "ODbL-1.0",
                "heightBasisCounts": dict(bases), "tiles": {}}
    for (col, row), features in sorted(tiles.items()):
        name = f"{col}-{row}"
        body = compact(features)
        digest = hashlib.sha256(body.encode()).hexdigest()[:12]
        filename = f"{name}.{digest}.json"
        (output / filename).write_text(body)
        manifest["tiles"][name] = filename
    (output / "manifest.json").write_text(compact(manifest) + "\n")
    print(sum(bases.values()), "unique footprints across", len(tiles), "chunks")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    compile_package(args.archive, args.output)
