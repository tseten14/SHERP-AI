"""Extract bounded, ground-referenced surface profiles from the capture DSM.

Input footprints are released OSM geometries. Only the named demo buildings
are processed; distinct disconnected components and courtyards are rejected.
"""

import argparse
import json
from pathlib import Path
import numpy as np
from scipy import ndimage
from shapely import contains_xy
from shapely.geometry import shape
from shapely.ops import unary_union

DEMO = {
    "osm/way/154202613",
    "osm/way/154202660",
    "osm/way/154202607",
    "osm/way/99883661",
    "osm/way/154203688",
    "osm/way/97181956",
    "osm/way/30839105",
    "osm/way/30839085",
    # Hill Auditorium's aggregate outline is hidden by the archive: sample its
    # real structural parts independently and retain the ones with good returns.
    "osm/way/412290302",
    "osm/way/984790871",
    "osm/way/984790872",
    "osm/way/984790873",
    "osm/way/984790874",
    "osm/way/984790886",
    "osm/way/300676078",  # Angell Hall
    "osm/way/97181955",
}


def extract(cache, footprints, output):
    data = np.load(cache)
    surf, ground, gaps, dist = [
        data[key] for key in ("surface", "ground", "gaps", "ground_distance")
    ]
    west, south, east, north = data["bounds"]
    H, W = surf.shape
    dx = (east - west) / W
    dy = (north - south) / H
    grouped = {}
    with footprints.open() as f:
        for line in f:
            row = json.loads(line)
            prop = row["properties"]
            key = prop["id"]
            if key in DEMO:
                grouped.setdefault(key, {"name": prop.get("name"), "shapes": []})[
                    "shapes"
                ].append(shape(row["geometry"]))
    out = {}
    for key, record in grouped.items():
        polygon = unary_union(record["shapes"])
        if polygon.geom_type != "Polygon" or polygon.interiors:
            continue
        a, b, c, d = polygon.bounds
        il, ih = int((a - west) / dx) - 4, int((c - west) / dx) + 5
        jl, jh = int((north - d) / dy) - 4, int((north - b) / dy) + 5
        if il < 0 or jl < 0 or ih >= W or jh >= H:
            continue
        sub = np.s_[jl:jh, il:ih]
        xx, yy = np.meshgrid(
            west + (np.arange(il, ih) + 0.5) * dx,
            north - (np.arange(jl, jh) + 0.5) * dy,
        )
        footprint = contains_xy(polygon, xx, yy)
        inside = ndimage.binary_erosion(footprint, iterations=2)
        valid = inside & (gaps[sub] < 1.42)
        perimeter = (
            ndimage.binary_dilation(footprint, iterations=3)
            & ~footprint
            & (dist[sub] < 3)
        )
        if valid.sum() < 60 or not perimeter.any() or valid.sum() < 0.9 * inside.sum():
            continue
        g = np.median(ground[sub][perimeter])
        height = surf[sub] - g
        lo, hi = np.percentile(height[valid], [3, 97])
        if (
            lo < 2.5
            or hi - lo < 1
            or np.ptp(np.percentile(ground[sub][perimeter], [10, 90])) > 2.5
        ):
            continue
        # Continuation to the footprint eave uses the nearest interior sample.
        # Trimming the tails avoids vegetation overlaps and isolated equipment spikes.
        nearest = ndimage.distance_transform_edt(
            ~valid, return_distances=False, return_indices=True
        )
        deltas = np.clip(
            np.rint((hi - np.clip(height[tuple(nearest)], lo, hi)) * 10), 0, 255
        ).astype("u1")
        import base64

        out[key] = dict(
            name=record["name"],
            footprint=list(polygon.bounds),
            outline=[
                [round(a, 8), round(b, 8)]
                for a, b in list(polygon.exterior.coords)[:-1]
            ],
            area=polygon.area,
            nw=[xx[0, 0], yy[0, 0]],
            step=[dx, dy],
            width=ih - il,
            height=jh - jl,
            ceiling=round(hi, 2),
            rise=round((hi - lo), 2),
            sourceCells=int(valid.sum()),
            samples=base64.b64encode(deltas.tobytes()).decode("ascii"),
        )
    output.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    for key, row in out.items():
        print(key, row["name"], row["sourceCells"], row["ceiling"], row["rise"])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("surface", type=Path)
    p.add_argument("footprints", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    extract(a.surface, a.footprints, a.output)
