"""Match 2025 MDOT daily traffic counts to released OSM ways in the Ann Arbor pilot."""
import argparse
import json
import math
from pathlib import Path

import requests
from pyproj import Transformer
from shapely.geometry import LineString, box, shape
from shapely.ops import transform
from shapely.strtree import STRtree

LAYER = "https://gisagomdot.state.mi.us/arcgis/rest/services/MDOT/MdotAadtCaadt2025/FeatureServer/0/query"
BOUNDS = (-83.797, 42.238, -83.687, 42.321)

def build(ways, output):
    params = dict(geometry=",".join(map(str, BOUNDS)), geometryType="esriGeometryEnvelope",
                  inSR=4326, outSR=4326, spatialRel="esriSpatialRelIntersects",
                  where="Aadt > 0 AND Year = '2025'", outFields="OBJECTID,Aadt,AadtCommercial",
                  returnGeometry="true", f="geojson", orderByFields="OBJECTID", resultRecordCount=500)
    rows = []
    while True:
        reply = requests.get(LAYER, params={**params, "resultOffset":len(rows)}, timeout=45)
        reply.raise_for_status()
        batch = reply.json()["features"]
        rows.extend(batch)
        if len(batch) < 500: break
    metric = Transformer.from_crs(4326, 26917, always_xy=True).transform
    lines, values = [], []
    for row in rows:
        geom = transform(metric, shape(row["geometry"]))
        attrs = row["properties"]
        for line in ([geom] if geom.geom_type == "LineString" else geom.geoms):
            if line.length < 5: continue
            lines.append(line)
            commercial = attrs["AadtCommercial"]
            values.append([int(attrs["Aadt"]), int(commercial) if commercial is not None else None, attrs["OBJECTID"]])
    tree = STRtree(lines)
    matches = {}
    for text in ways.open():
        f = json.loads(text); p = f["properties"]
        if not p.get("drive") or p.get("subclass") in ("service","track") or f["geometry"]["type"]!="LineString": continue
        geo = shape(f["geometry"])
        if not box(*BOUNDS).contains(geo): continue
        line = transform(metric,geo)
        if line.length < 9: continue
        chosen = []
        for frac in (.15,.5,.85):
            s = line.length*frac; pt = line.interpolate(s)
            a,b = line.interpolate(s-1),line.interpolate(s+1)
            scores=[]
            for i in tree.query(pt.buffer(11)):
                ref=lines[i]; d=ref.distance(pt)
                t=ref.project(pt); c=ref.interpolate(max(0,t-2)); e=ref.interpolate(min(ref.length,t+2))
                lengths=a.distance(b)*c.distance(e)
                if lengths<.1: continue
                dot=abs((b.x-a.x)*(e.x-c.x)+(b.y-a.y)*(e.y-c.y))/lengths
                if dot>math.cos(math.radians(14)) and d<9: scores.append((d+18*(1-dot),int(i)))
            scores.sort()
            if not scores or (len(scores)>1 and scores[1][0]-scores[0][0]<2 and values[scores[0][1]]!=values[scores[1][1]]): break
            chosen.append(values[scores[0][1]])
        if len(chosen)==3 and chosen[0]==chosen[1]==chosen[2]:
            matches[p["id"]]=chosen[0]
    if not matches: raise ValueError("No 2025 matches")
    output.write_text(json.dumps(dict(sorted(matches.items())),separators=(",",":"))+"\n")
    print(f"{len(rows)} MDOT sections, {len(matches)} matched road IDs")
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("ways",type=Path);p.add_argument("output",type=Path);a=p.parse_args()
    build(a.ways,a.output)
