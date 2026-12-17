"""Check the local Census place against measured pilot and optional city raster coverage."""

import json
from pathlib import Path

import numpy as np
from PIL import Image
from shapely.affinity import translate
from shapely.geometry import box, shape
from shapely.ops import transform

from geography import DATA, PROJECT, ORIGIN, REPO, digest

BOUNDARY_SOURCE = (
    "https://www2.census.gov/geo/tiger/TIGER2025/PLACE/tl_2025_26_place.zip"
)
BOUNDARY_SHA = "de5dd4127a17e71dc98fbf714540cede8c932a8d3eb2ae9fc66ddb496b8c4d82"
# Projected UTM17N envelope includes a 500 m buffer plus complete edge cells.
CITY_BOUNDS = (267500, 4677000, 280812, 4690312)
PILOT_BOUNDS = (-83.767, 42.260, -83.721, 42.294)
PUBLIC = REPO / "apps/web/public/realworld"


def boundary(city=DATA):
    """Census incorporated place in longitude/latitude, preserving holes and islands."""
    path = Path(city) / "raw/boundary.geojson"
    if digest(path) != BOUNDARY_SHA:
        raise ValueError("Ann Arbor TIGER/Line 2025 boundary hash mismatch")
    (feature,) = json.loads(path.read_text())["features"]
    metadata = feature["properties"]
    geom = shape(feature["geometry"])
    if (
        metadata["geoid"] != "2603000"
        or metadata["source"] != BOUNDARY_SOURCE
        or not geom.is_valid
    ):
        raise ValueError("Expected valid Ann Arbor incorporated place geometry")
    return geom


def local_boundary(city=DATA):
    return translate(
        transform(PROJECT.transform, boundary(city)), -ORIGIN[0], -ORIGIN[1]
    )


def pilot_rasters():
    """Read all 16 decimetre elevation tiles and check both published photo digests."""
    root = PUBLIC / "elevation-v1"
    source = json.loads((root / "manifest.json").read_text())
    if (
        tuple(source["bounds"]) != PILOT_BOUNDS
        or source["size"] != 1024
        or source["chunk"] != 256
    ):
        raise ValueError("Unexpected pilot elevation grid")
    heights = []
    for y in range(4):
        for x in range(4):
            key = f"{x}-{y}"
            path = root / source["tiles"][key]
            if (
                path.name != f"{key}.{digest(path)[:12]}.bin"
                or path.stat().st_size != 256 * 256 * 2
            ):
                raise ValueError(f"Damaged elevation tile {key}")
            heights.append(np.fromfile(path, dtype="<i2"))
    limits = [float(np.min(heights)) / 10, float(np.max(heights)) / 10]
    if (
        max(
            abs(a - b)
            for a, b in zip(limits, [source["minMeters"], source["maxMeters"]])
        )
        > 0.051
    ):
        raise ValueError("Elevation extrema disagree with 3DEP source")
    credits = (PUBLIC / "NAIP_2024.txt").read_text()
    imagery = {}
    for file in ("ann-arbor-naip-2024.webp", "capture/naip-2024.webp"):
        path = PUBLIC / file
        if f"{digest(path)}  {file}" not in credits:
            raise ValueError(f"Damaged NAIP image {file}")
        with Image.open(path, formats=["WEBP"]) as image:
            imagery[file] = image.size
    return {
        "bounds_wgs84": PILOT_BOUNDS,
        "elevation_m": limits,
        "dem": source["source"],
        "USDA_NAIP_2024": imagery,
    }


def preflight(city=DATA):
    place = boundary(city)
    utm = transform(PROJECT.transform, place)
    pilot = transform(PROJECT.transform, box(*PILOT_BOUNDS))
    overlap = utm.intersection(pilot).area
    if not box(*CITY_BOUNDS).covers(utm.buffer(500)):
        raise ValueError("Full-city raster envelope misses the buffered place")
    return dict(
        source=BOUNDARY_SOURCE,
        boundary_sha256=BOUNDARY_SHA,
        geoid="2603000",
        bounds_wgs84=place.bounds,
        projected_crs="EPSG:32617",
        projected_area_km2=utm.area / 1e6,
        islands=len(place.geoms),
        holes=sum(len(p.interiors) for p in place.geoms),
        pilot=pilot_rasters(),
        pilot_intersection_km2=overlap / 1e6,
        pilot_coverage_fraction=overlap / utm.area,
        requested_raster_bounds_m=CITY_BOUNDS,
        buffer_m=500,
    )


if __name__ == "__main__":
    print(json.dumps(preflight(), indent=2))
