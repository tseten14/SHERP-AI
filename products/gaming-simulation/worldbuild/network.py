"""Derive directed street and pedestrian edges from shared OSM node IDs."""

from collections import defaultdict
from itertools import pairwise
import json
import math
import xml.etree.ElementTree as ET
from shapely.geometry import LineString, Point
from geography import CLIP, DATA, xy

WALK = {"footway", "steps", "pedestrian", "path", "cycleway"}
SKIP = {"construction", "proposed", "elevator", "corridor"}


def build():
    root = ET.parse(DATA / "raw/osm.xml")
    points = {
        n.get("id"): xy(float(n.get("lon")), float(n.get("lat")))
        for n in root.findall("node")
    }
    chunks = defaultdict(list)
    edges = []
    nodes = {}
    for way in root.findall("way"):
        t = {tag.get("k"): tag.get("v") for tag in way.findall("tag")}
        h = t.get("highway")
        if not h or h in SKIP or t.get("area") == "yes" or t.get("access") == "private":
            continue
        mode = "walk" if h in WALK else "motor"
        if t.get("motor_vehicle") == "no" and mode == "motor":
            mode = "walk"
        one = (
            t.get("oneway", "yes" if t.get("junction") == "roundabout" else "no")
            if mode == "motor"
            else t.get("oneway:foot")
        )
        for a, b in pairwise(n.get("ref") for n in way.findall("nd")):
            if a == b:
                continue
            line = LineString([points[a], points[b]]).intersection(CLIP)
            if line.geom_type != "LineString" or line.length < 0.01:
                continue
            axy, bxy = line.coords
            if not CLIP.covers(Point(points[a])):
                a = f"edge/{a}/{b}/start"
            if not CLIP.covers(Point(points[b])):
                b = f"edge/{way.get('id')}/{b}/end"
            nodes[a] = axy
            nodes[b] = bxy
            eid = len(edges)
            edges.append(
                dict(
                    source="way/" + way.get("id"),
                    a=a,
                    b=b,
                    mode=mode,
                    forward=one != "-1",
                    reverse=one not in ("yes", "1", "true"),
                    length_m=round(line.length, 3),
                    crossing=t.get("footway") == "crossing",
                    bridge=t.get("bridge"),
                    layer=t.get("layer", "0"),
                    lanes=t.get("lanes"),
                    maxspeed=t.get("maxspeed"),
                )
            )
            from shapely.geometry import box

            x0, y0, x1, y1 = line.bounds
            for x in range(math.floor(x0 / 160), math.floor(x1 / 160) + 1):
                for y in range(math.floor(y0 / 160), math.floor(y1 / 160) + 1):
                    if line.intersects(
                        box(x * 160, y * 160, (x + 1) * 160, (y + 1) * 160)
                    ):
                        chunks[f"{x}_{y}"].append(eid)
    restrictions = json.loads((DATA / "inventory.json").read_text())["restrictions"]
    output = dict(nodes=nodes, edges=edges, chunks=chunks, restrictions=restrictions)
    (DATA / "network.json").write_text(json.dumps(output, separators=(",", ":")))
    print(len(nodes), "nodes,", len(edges), "edges")


if __name__ == "__main__":
    build()
