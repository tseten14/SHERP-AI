"""Fit historical deck sections to mapped bridge ways from classified USGS EPT returns.

Pass an expanded SHERP-AI archive, output JSON, and one or more OSM way ID=EPT
cache entries. The caches use downloadLidar in usgs-ept.ts around the full way.
Offline dependencies are numpy, scipy, pyproj and laspy[lazrs].
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sqlite3

import laspy
import numpy as np
from pyproj import Transformer
from scipy.spatial import cKDTree

METRIC = Transformer.from_crs(3857, 32617, always_xy=True)
TO_LOCAL = Transformer.from_crs(4326, 32617, always_xy=True)
TO_GEO = Transformer.from_crs(32617, 4326, always_xy=True)
EPT = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019"


def geo(point, elevation):
    return [*[round(v, 7) for v in TO_GEO.transform(*point)], round(float(elevation), 2)]


def fit(db, fid, cache):
    row = db.execute("SELECT feature FROM objects WHERE id = ?", (fid,)).fetchone()
    f = json.loads(row[0])
    tags = f["properties"]["tags"]
    tags = json.loads(tags) if isinstance(tags,str) else tags
    assert f["geometry"]["type"] == "LineString" and tags.get("bridge") not in (None, "no")
    points = np.array([TO_LOCAL.transform(*v) for v in f["geometry"]["coordinates"]])
    cloud, inputs = [], []
    for node in json.loads((cache / "nodes.json").read_text())["inventory"]:
        path = cache / "ept-data" / (node["key"] + ".laz")
        las = laspy.read(path)
        x, y = METRIC.transform(las.x, las.y)
        classes = np.asarray(las.classification)
        keep = np.isin(classes, [2, 17]) & ~np.asarray(las.withheld, dtype=bool)
        near = np.all((np.c_[x, y] >= points.min(axis=0) - 60) & (np.c_[x, y] <= points.max(axis=0) + 60), axis=1)
        keep &= near
        if np.any(keep):
            cloud.append(np.c_[x[keep], y[keep], las.z[keep], classes[keep]])
            inputs.append([node["key"], hashlib.sha256(path.read_bytes()).hexdigest()])
    samples = np.vstack(cloud)
    tree = cKDTree(samples[:, :2])
    legs = np.r_[0,np.cumsum(np.linalg.norm(np.diff(points,axis=0),axis=1))]
    count = int(np.ceil(legs[-1]/4))+1
    stations, returns = [], Counter()
    side_limits=[]
    for station in np.linspace(0, legs[-1], count):
        xy = [np.interp(station, legs, points[:, i]) for i in (0,1)]
        observed = samples[tree.query_ball_point(xy, 2.5)]
        cls = 17
        use = observed[observed[:,3] == cls]
        if len(use) < 5 and min(station, legs[-1]-station) < 6:
            cls = 2
            use = observed[observed[:,3] == cls]
        if len(use) < 5 or np.ptp(np.percentile(use[:,2],[10,90])) > 0.35:
            raise ValueError(f"{fid}: sparse or vertically ambiguous at {station:.2f} m")
        if cls == 17:
            idx = min(len(points)-2, max(0,np.searchsorted(legs,station)-1))
            direction=points[idx+1]-points[idx]; direction/=np.linalg.norm(direction)
            cross_axis=np.array([-direction[1],direction[0]])
            nearby=samples[tree.query_ball_point(xy,24)]
            deck=nearby[(nearby[:,3]==17) & (np.abs((nearby[:,:2]-xy) @ direction)<2.0) &
                        (np.abs(nearby[:,2]-np.median(use[:,2]))<.4)]
            across=(deck[:,:2]-xy)@cross_axis
            if len(across)>=30: side_limits.append(np.percentile(across,[3,97]))
        returns[int(cls)] += len(use)
        stations.append([*geo(xy, np.median(use[:,2])), cls, len(use)])
    # Flat off-carriageway Class 2 clusters tie NAVD88 to the local terrain grid.
    points2 = samples[samples[:,3] == 2]
    cells = np.floor(points2[:,:2]/8).astype(int)
    anchors = []
    for cell in np.unique(cells, axis=0):
        pts = points2[np.all(cells == cell,axis=1)]
        if len(pts) < 12 or np.ptp(np.percentile(pts[:,2],[10,90])) > 0.24: continue
        xy = np.median(pts[:,:2],axis=0)
        distance = min(np.linalg.norm(xy-(a+np.clip(np.dot(xy-a,b-a)/np.dot(b-a,b-a),0,1)*(b-a))) for a,b in zip(points,points[1:]))
        if 10 < distance < 43:
            anchors.append((distance,geo(xy,np.median(pts[:,2]))))
    if len(anchors)<4: raise ValueError(fid + ": too few independent ground ties")
    width = None
    if len(side_limits) >= len(stations)//2:
        left,right=np.median(side_limits,axis=0)
        # Conservative symmetric supported band around the mapped road axis.
        width=round(float(2*min(-left,right)),2) if left < 0 < right else None
    return {"supportedWidthM":width,"name":f["properties"].get("name"),"points":stations,"anchors":[p for _,p in sorted(anchors)[:24]],
            "returns":dict(returns),"inputNodes":inputs}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("ways",nargs="+")
    args=parser.parse_args()
    with sqlite3.connect(f"file:{args.archive}?mode=ro",uri=True) as db:
        profiles={fid:fit(db,fid,Path(folder)) for fid,folder in (arg.split("=",1) for arg in args.ways)}
    args.output.write_text(json.dumps({"source":EPT,"surveyYear":2016,"verticalDatum":"NAVD88 Geoid12B, metres","profiles":profiles},separators=(",",":"))+"\n")
    for k,p in profiles.items():print(k,len(p["points"]),p["returns"],len(p["anchors"]))
