"""Compare compiled geographic records with the z16 features supplied to skyline.py.
Pass the buffered ogr2ogr GeoJSONSeq export and an output JSON path. Run at repo root.
"""
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import subprocess

import numpy as np
from pyproj import Geod, Transformer
from shapely import make_valid, union_all, get_parts, orient_polygons
from shapely.geometry import Polygon, shape
from shapely.ops import transform

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("features",type=Path)
parser.add_argument("output",type=Path)
args=parser.parse_args()
public=Path("apps/web/public/realworld")
base=public/"skyline-v1"
m=json.loads((base/"manifest.json").read_text())
geo=Geod(ellps="WGS84")
utm=Transformer.from_crs(4326,32617,always_xy=True).transform
sources=defaultdict(list)
for line in args.features.read_text().splitlines():
    feature=json.loads(line.lstrip("\x1e"))
    sources[feature["properties"]["id"]].append(shape(feature["geometry"]))

def summary(values):
    return dict(zip(["min","median","p95","max"],np.round(np.percentile(values,[0,50,95,100]),7).tolist())) if values else {}

def orientation(poly):
    # Principal axis of polygon area. Rectangle fits can jump between tied
    # supporting edges even for indistinguishable footprints.
    cx,cy=poly.centroid.coords[0]
    xx=yy=xy=0.0
    for part in get_parts(orient_polygons(poly)):
        if part.geom_type != "Polygon": continue
        for ring in [part.exterior,*part.interiors]:
            coordinates=np.asarray(ring.coords)-[cx,cy]
            x,y=coordinates[:-1].T; u,v=coordinates[1:].T
            cross=x*v-u*y
            xx+=np.sum((x*x+x*u+u*u)*cross)/12
            yy+=np.sum((y*y+y*v+v*v)*cross)/12
            xy+=np.sum((2*x*y+x*v+u*y+2*u*v)*cross)/24
    eigen,axes=np.linalg.eigh([[xx,xy],[xy,yy]])
    if eigen[0]<=0 or eigen[1] < 1.3**2 * eigen[0]: return None
    return math.degrees(math.atan2(axes[1,1],axes[0,1]))%180

overlap,displacement,area_difference,angle_difference,record_ids=[],[],[],[],set()
duplicates,invalid,missing=0,0,0
exceptions=[]
for cell,file in m["tiles"].items():
    col,row=map(int,cell.split("-"))
    left,bottom=m["bounds"][0]+col*m["step"],m["bounds"][1]+row*m["step"]
    for fid,_,_,_,*shells in json.loads((base/file).read_text()):
        duplicates+=int(fid in record_ids)
        record_ids.add(fid)
        if fid not in sources: missing+=1; continue
        original=transform(utm,union_all([make_valid(g) for g in sources[fid]]))
        pieces=[]
        for xy,rings,tri in shells:
            coords=list(zip(xy[::2],xy[1::2]))
            outlines=[[(left+coords[i][0]/m["scale"],bottom+coords[i][1]/m["scale"]) for i in r] for r in rings]
            poly=Polygon(outlines[0],outlines[1:]);invalid+=int(not poly.is_valid)
            pieces.append(make_valid(poly))
        compiled=transform(utm,union_all(pieces))
        if compiled.is_empty or original.area==0: continue
        overlap.append(original.intersection(compiled).area/original.union(compiled).area)
        if overlap[-1]<.95: exceptions.append({"id":fid,"overlap":overlap[-1],"sourceAreaM2":original.area,"bakedAreaM2":compiled.area,"pieces":len(pieces)})
        displacement.append(original.centroid.distance(compiled.centroid))
        area_difference.append(100*abs(compiled.area-original.area)/original.area)
        before,after=orientation(original),orientation(compiled)
        if before is not None and after is not None:angle_difference.append(abs((before-after+90)%180-90))

# Independent ellipsoidal geodesic vs the first-order local frame currently used in all physics/geometry.
# Both a simple numerical round trip and discrepancy from a geodesic are reported.
frames=[]
for lat in [0,42.28,70]:
    phi=math.radians(lat);w=math.sqrt(1-.00669437999*math.sin(phi)**2)
    east=6378137/w*math.cos(phi)*math.pi/180;north=6335439.327/w**3*math.pi/180
    for radius in [100,500,2000]:
        errors=[];roundtrips=[]; examples=[]
        for x,z in [(x,z) for x in [-radius,0,radius] for z in [-radius,0,radius] if x or z]:
            lon1=-83.74+x/east;lat1=lat-z/north
            lon2,lat2,_=geo.fwd(-83.74,lat,math.degrees(math.atan2(x,-z)),math.hypot(x,z))
            examples.append([x,z,lon2,lat2])
            errors.append(geo.inv(lon1,lat1,lon2,lat2)[2])
            roundtrips.append(math.hypot((lon1+83.74)*east-x,(lat-lat1)*north-z))
        frames.append({"examples":examples,"latitude":lat,"squareRadiusM":radius,"maxGeodesicDiscrepancyM":max(errors),"maxRoundTripM":max(roundtrips)})

frames=json.loads(subprocess.check_output(["node","docs/reality-plus/check-projection.mjs"],input=json.dumps(frames),text=True))
args.output.write_text(json.dumps({"archiveSha256":m["archiveSha256"],"recordsCompared":len(overlap),"below95PercentOverlap":exceptions,"duplicateIds":duplicates,
 "invalidDecodedPolygons":invalid,"compiledIdsMissingSource":missing,"intersectionOverUnion":summary(overlap),
 "centroidShiftM":summary(displacement),"absoluteAreaChangePercent":summary(area_difference),
 "orientationChangeDegreesElongatedFootprints":summary(angle_difference),"coordinateFrameTrials":frames},indent=2)+"\n")
