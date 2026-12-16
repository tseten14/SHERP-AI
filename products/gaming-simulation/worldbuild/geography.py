"""Acquire and normalize the walkable Main–State–South University study area."""

import hashlib
import json
import os
from pathlib import Path
import xml.etree.ElementTree as ET
from urllib.request import urlopen
import sqlite3

import numpy as np
from pyproj import Transformer
from shapely import make_valid
from shapely.geometry import LineString, Point, Polygon, box, mapping
from shapely.ops import polygonize, unary_union

DATA = (
    Path(
        os.environ.get(
            "SHERPAI_GAME_DATA",
            Path.home() / "Library/Application Support/SherpAI/Gaming Simulation",
        )
    )
    / "ann-arbor"
)
REPO = Path(__file__).resolve().parents[3]
BOUNDS = (-83.7508, 42.2728, -83.7324, 42.2828)
URL = "https://api.openstreetmap.org/api/0.6/map?bbox=" + ",".join(map(str, BOUNDS))
PROJECT = Transformer.from_crs(4326, 32617, always_xy=True)
INVERSE = Transformer.from_crs(32617, 4326, always_xy=True)
ORIGIN = PROJECT.transform(-83.743, 42.278)


def xy(lon, lat):
    e, n = PROJECT.transform(lon, lat)
    return e - ORIGIN[0], n - ORIGIN[1]


CLIP = Polygon([xy(x, y) for x, y in box(*BOUNDS).exterior.coords])


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


class Terrain:
    def __init__(self):
        directory = REPO / "apps/web/public/realworld/elevation-v1"
        self.meta = json.loads((directory / "manifest.json").read_text())
        self.grid = np.empty((1024, 1024))
        for key, name in self.meta["tiles"].items():
            x, y = map(int, key.split("-"))
            self.grid[y * 256 : (y + 1) * 256, x * 256 : (x + 1) * 256] = (
                np.fromfile(directory / name, dtype="<i2").reshape(256, 256) * 0.1
            )

    def __call__(self, x, y):
        lon, lat = INVERSE.transform(
            np.asarray(x) + ORIGIN[0], np.asarray(y) + ORIGIN[1]
        )
        w, s, e, n = self.meta["bounds"]
        u = np.clip((np.asarray(lon) - w) / (e - w) * 1024 - 0.5, 0, 1022)
        v = np.clip((n - np.asarray(lat)) / (n - s) * 1024 - 0.5, 0, 1022)
        i, j = u.astype(int), v.astype(int)
        a, b = u - i, v - j
        return (self.grid[j, i] * (1 - a) + self.grid[j, i + 1] * a) * (1 - b) + (
            self.grid[j + 1, i] * (1 - a) + self.grid[j + 1, i + 1] * a
        ) * b


def normalize():
    raw = DATA / "raw/osm.xml"
    raw.parent.mkdir(exist_ok=True, parents=True)
    if not raw.exists():
        tmp = raw.with_suffix(".partial")
        with urlopen(URL, timeout=90) as response:
            tmp.write_bytes(response.read())
        ET.parse(tmp)
        tmp.replace(raw)
    tree = ET.parse(raw)
    points = {
        n.attrib["id"]: xy(float(n.attrib["lon"]), float(n.attrib["lat"]))
        for n in tree.findall("node")
    }
    tags = lambda el: {t.attrib["k"]: t.attrib["v"] for t in el.findall("tag")}
    ways = {
        w.attrib["id"]: [n.attrib["ref"] for n in w.findall("nd")]
        for w in tree.findall("way")
    }
    features = []

    def add(fid, kind, geom, attrs, **extra):
        geom = make_valid(geom).intersection(CLIP)
        if not geom.is_empty:
            features.append(
                dict(id=fid, kind=kind, geometry=mapping(geom), tags=attrs, **extra)
            )

    used = set()
    for r in tree.findall("relation"):
        t = tags(r)
        if t.get("type") != "multipolygon" or "building" not in t:
            continue
        groups = {"outer": [], "inner": []}
        members = []
        for m in r.findall("member"):
            ref = m.get("ref")
            role = m.get("role") or "outer"
            if m.get("type") == "way" and ref in ways and role in groups:
                groups[role].append(LineString([points[n] for n in ways[ref]]))
                members.append(ref)
        outer = unary_union(list(polygonize(groups["outer"])))
        if not outer.is_empty:
            add(
                "relation/" + r.get("id"),
                "building",
                outer.difference(unary_union(list(polygonize(groups["inner"])))),
                t,
            )
            used.update(members)
    for w in tree.findall("way"):
        wid = w.get("id")
        refs = ways[wid]
        t = tags(w)
        coords = [points[n] for n in refs]
        if len(coords) < 2:
            continue
        if (
            "building" in t
            and wid not in used
            and len(coords) > 3
            and refs[0] == refs[-1]
        ):
            add("way/" + wid, "building", Polygon(coords), t)
        elif "highway" in t and t.get("area") != "yes":
            add("way/" + wid, "road", LineString(coords), t, node_ids=refs)
        elif (
            len(coords) > 3
            and refs[0] == refs[-1]
            and any(k in t for k in ("landuse", "leisure", "natural", "amenity"))
        ):
            add("way/" + wid, "area", Polygon(coords), t)
    for node in tree.findall("node"):
        t = tags(node)
        if t and any(
            k in t
            for k in (
                "amenity",
                "highway",
                "natural",
                "historic",
                "tourism",
                "traffic_sign",
            )
        ):
            add("node/" + node.get("id"), "point", Point(points[node.get("id")]), t)
    archive = REPO / "apps/web/map-data/ann-arbor.mbtiles"
    with sqlite3.connect(archive.as_uri() + "?mode=ro", uri=True) as conn:
        for fid, blob in conn.execute(
            "select id,feature from objects where class='greenery' and id like 'ann_arbor_trees/%'"
        ):
            f = json.loads(blob)
            g = f["geometry"]
            if (
                g["type"] == "Point"
                and BOUNDS[0] <= g["coordinates"][0] <= BOUNDS[2]
                and BOUNDS[1] <= g["coordinates"][1] <= BOUNDS[3]
            ):
                add(
                    fid,
                    "tree",
                    Point(xy(*g["coordinates"][:2])),
                    {"type": f["properties"].get("subclass", "tree")},
                )
    restrictions = [
        dict(
            id=r.get("id"),
            tags=tags(r),
            members=[m.attrib for m in r.findall("member")],
        )
        for r in tree.findall("relation")
        if tags(r).get("type") == "restriction"
    ]
    payload = dict(
        source=URL,
        sha256=digest(raw),
        bounds=BOUNDS,
        origin=ORIGIN,
        crs="EPSG:32617",
        features=features,
        restrictions=restrictions,
    )
    (DATA / "inventory.json").write_text(json.dumps(payload, separators=(",", ":")))
    print(len(features), "features;", len(restrictions), "restriction relations")


if __name__ == "__main__":
    normalize()
