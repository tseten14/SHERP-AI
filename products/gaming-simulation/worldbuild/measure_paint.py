"""Measure vertical separation of actual baked paint and the rendered asphalt mesh."""

import argparse
import json
from geography import DATA
import trimesh
import numpy as np
from shapely import STRtree, polygons, points

parser = argparse.ArgumentParser()
parser.add_argument("--lod", choices=["source", "near", "far"], default="source")
lod = parser.parse_args().lod
folder = "chunks" if lod == "source" else "optimized"
suffix = "-far.glb" if lod == "far" else ".glb"
root = DATA
records = []
for key in json.loads((root / "world.json").read_text())["chunks"]:
    scene = trimesh.load_scene(root / folder / (key + suffix), process=False).geometry
    if "asphalt" not in scene:
        continue
    road = scene["asphalt"].triangles
    xy = road[:, :, [0, 2]]
    index = STRtree(polygons(xy))
    detail = root / "road-detail" / f"{key}.glb"
    if lod != "far" and detail.exists():
        scene.update(trimesh.load_scene(detail, process=False).geometry)
    for kind in ("paint", "lane_dash", "crosswalk", "approach"):
        if kind not in scene:
            continue
        centers = scene[kind].triangles.mean(axis=1)
        point, face = index.query(points(centers[:, [0, 2]]), predicate="covered_by")
        a, b, c = xy[face].transpose(1, 0, 2)
        q = centers[point][:, [0, 2]] - a

        def cross(u, v):
            return u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]

        det = cross(b - a, c - a)
        h = road[face, :, 1]
        z = (
            h[:, 0]
            + (h[:, 1] - h[:, 0]) * cross(q, c - a) / det
            + (h[:, 2] - h[:, 0]) * cross(b - a, q) / det
        )
        dz = (centers[point, 1] - z) * 1000
        records.append(
            dict(
                key=key,
                kind=kind,
                captured=len(dz),
                off=int(len(centers) - len(np.unique(point))),
                low=int((dz < 0).sum()),
                high=int((dz > 20).sum()),
                min=float(dz.min()) if len(dz) else None,
                max=float(dz.max()) if len(dz) else None,
            )
        )
print(
    json.dumps(
        dict(
            count=sum(r["captured"] for r in records),
            off=sum(r["off"] for r in records),
            below=sum(r["low"] for r in records),
            above20=sum(r["high"] for r in records),
            min_mm=min(r["min"] for r in records if r["min"] is not None),
            max_mm=max(r["max"] for r in records if r["max"] is not None),
            records=records,
        ),
        indent=2,
    )
)

if not records or any(r["off"] or r["low"] or r["high"] for r in records):
    raise SystemExit("Unsupported paint or invalid vertical clearance")
