"""Prepare and sample local 3DEP / NAIP grids. Only --fetch permits network requests."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import urlencode

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
from aerial import Orthophoto
from city_extent import CITY_BOUNDS, PILOT_BOUNDS, preflight
from geography import DATA, INVERSE, ORIGIN, Terrain, digest

SOURCES = {
    "dem": "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer",
    "naip": "https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer",
}
# Limits per tile give an aggregate cap of 168 MB for both source mosaics.
LAYERS = {"dem": (1024, "tif", 4500000), "naip": (2048, "jpg", 6000000)}
ROOT = DATA / "raw/city-rasters"
MANIFEST = ROOT / "manifest.json"
SIDE = 4
SCENES = [
    f"m_42083{quad}_{part}_17_060_2024100{day}"
    for quad, day in [(42, 3), (43, 2), (50, 3), (51, 2)]
    for part in (["ne", "nw", "se", "sw"] if quad < 50 else ["ne", "nw"])
]


def sources():
    w, s, e, n = CITY_BOUNDS
    step = (e - w) // SIDE
    for y in range(SIDE):
        for x in range(SIDE):
            left, top = w + x * step, n - y * step
            bbox = [left, top - step, left + step, top]
            for layer, (size, ext, cap) in LAYERS.items():
                query = dict(
                    bbox=",".join(map(str, bbox)),
                    bboxSR=32617,
                    imageSR=32617,
                    adjustAspectRatio="false",
                    size=f"{size},{size}",
                )
                if layer == "dem":
                    query.update(
                        format="tiff",
                        pixelType="F32",
                        renderingRule='{"rasterFunction":"None"}',
                    )
                else:
                    query.update(format="jpg", bandIds="0,1,2", compressionQuality=91)
                query.update(interpolation="RSP_BilinearInterpolation", f="image")
                yield dict(
                    name=f"{layer}-{x}-{y}.{ext}",
                    x=x,
                    y=y,
                    bounds=bbox,
                    layer=layer,
                    url=SOURCES[layer] + "/exportImage?" + urlencode(query, safe=","),
                )


def pixels(record, path):
    layer = record["layer"]
    size, _, limit = LAYERS[layer]
    if path.stat().st_size > limit:
        raise ValueError("Unexpected raster size")
    with Image.open(path, formats=["TIFF" if layer == "dem" else "JPEG"]) as image:
        if image.size != (size, size) or image.mode != (
            "F" if layer == "dem" else "RGB"
        ):
            raise ValueError(f"Unexpected raster format in {path.name}")
        if layer == "dem":
            w, s, e, n = record["bounds"]
            if (
                32617 not in image.tag_v2[34735]
                or not np.allclose(
                    image.tag_v2[33922][-3:-1], (w, n), atol=0.01, rtol=0
                )
                or not np.allclose(
                    image.tag_v2[33550][:2], ((e - w) / size, (n - s) / size)
                )
            ):
                raise ValueError("GeoTIFF registration mismatch")
        data = np.asarray(image)
    if layer == "dem" and not (data.min() > 100 and data.max() < 450):
        raise ValueError("Invalid or missing Ann Arbor elevation")
    if layer == "naip" and (data.std() < 4 or np.mean(data.max(axis=2) < 3) > 0.02):
        raise ValueError("Missing aerial coverage")
    return data


def download(record):
    path = ROOT / record["name"]
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=ROOT) as tmp:
            subprocess.run(
                [
                    "curl",
                    "-fLsS",
                    "--retry",
                    "2",
                    "--max-time",
                    "60",
                    "--max-filesize",
                    str(LAYERS[record["layer"]][2]),
                    "-o",
                    tmp.name,
                    record["url"],
                ],
                check=True,
            )
            pixels(record, Path(tmp.name))
            path.hardlink_to(tmp.name)
    else:
        pixels(record, path)
    print(path.name, path.stat().st_size, flush=True)
    return dict(record, sha256=digest(path), bytes=path.stat().st_size)


def fetch():
    stats = preflight()
    ROOT.mkdir(parents=True, exist_ok=True)
    print(
        "Estimated 67.1 MB raw elevation + 25–55 MB JPEG. Hard file caps total 168 MB.",
        flush=True,
    )
    with ThreadPoolExecutor(max_workers=3) as pool:
        entries = list(pool.map(download, sources()))
    result = dict(
        schema=1,
        created_utc=datetime.now(timezone.utc).isoformat(),
        extent=stats,
        tiles=entries,
        attribution="US Census Bureau TIGER/Line 2025, USGS 3DEP and USDA NAIP. US government public domain.",
        naip_primary_scenes=SCENES,
        naip_catalog_checked="2026-12-15",
    )
    tmp = MANIFEST.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, indent=2))
    tmp.replace(MANIFEST)


def load_grid(layer):
    """Stitch only for authoring. The native runtime streams the prepared cells."""
    manifest = json.loads(MANIFEST.read_text())
    expected = list(sources())
    if len(manifest["tiles"]) != len(expected) or manifest["schema"] != 1:
        raise ValueError("Incomplete full-city raster manifest")
    size = LAYERS[layer][0]
    side = size * SIDE
    result = (
        np.empty((side, side), dtype=np.float32)
        if layer == "dem"
        else np.empty((side, side, 3), dtype=np.uint8)
    )
    for record, spec in zip(manifest["tiles"], expected, strict=True):
        if any(record[k] != v for k, v in spec.items()):
            raise ValueError(f"Unexpected raster entry {spec['name']}")
        if record["layer"] != layer:
            continue
        path = ROOT / spec["name"]
        if (
            path.is_symlink()
            or path.stat().st_size != record["bytes"]
            or digest(path) != record["sha256"]
        ):
            raise ValueError(f"Raster integrity failure {path.name}")
        x, y = record["x"] * size, record["y"] * size
        result[y : y + size, x : x + size] = pixels(spec, path)
    result.setflags(write=False)
    return result


def coordinates(x, y, side):
    w, s, e, n = CITY_BOUNDS
    east, north = np.broadcast_arrays(
        np.asarray(x) + ORIGIN[0], np.asarray(y) + ORIGIN[1]
    )
    if not np.all((east >= w) & (east <= e) & (north >= s) & (north <= n)):
        raise ValueError("Coordinates outside the prepared Ann Arbor raster envelope")
    pitch = (e - w) / side
    return (n - north) / pitch - 0.5, (east - w) / pitch - 0.5


def pilot_weight(x, y):
    # Feather the outer 128 m of the original overview, well outside the pilot.
    w, s, e, n = PILOT_BOUNDS
    lon, lat = INVERSE.transform(np.asarray(x) + ORIGIN[0], np.asarray(y) + ORIGIN[1])
    metres = np.minimum(
        np.minimum(lon - w, e - lon) * 82500, np.minimum(lat - s, n - lat) * 111100
    )
    t = np.clip(metres / 128.0, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


class CityTerrain:
    """Callable with pilot-relative east/north metres. Returns absolute elevation in metres."""

    def __init__(self):
        self.grid = load_grid("dem")
        self.pilot = Terrain()

    def __call__(self, x, y):
        x, y = np.broadcast_arrays(x, y)
        row, col = coordinates(x, y, self.grid.shape[0])
        # Preserve zero-dimensional scalar results and allow broadcast array inputs.
        height = map_coordinates(
            self.grid,
            [row.ravel(), col.ravel()],
            order=1,
            mode="nearest",
            output=np.float64,
        ).reshape(row.shape)
        weight = pilot_weight(x, y)
        if np.any(weight):
            return height * (1 - weight) + self.pilot(x, y) * weight
        return height[()] if height.ndim == 0 else height


class CityOrtho:
    """Return a north-up RGB image of a square specified from its local southwest corner."""

    def __init__(self):
        self.grid = load_grid("naip")
        self.pilot = Orthophoto()

    def tile(self, x, y, metres, pixels=256):
        axis = (np.arange(pixels) + 0.5) * metres / pixels
        east, north = np.meshgrid(x + axis, y + metres - axis)
        row, col = coordinates(east, north, self.grid.shape[0])
        weight = pilot_weight(east, north)
        if weight.min() == 1:
            return self.pilot.tile(x, y, metres, pixels)
        result = np.stack(
            [
                map_coordinates(self.grid[:, :, i], [row, col], order=1, mode="nearest")
                for i in range(3)
            ],
            axis=-1,
        )
        if weight.max() > 0:
            old = np.asarray(self.pilot.tile(x, y, metres, pixels))
            weight = weight[:, :, None]
            result = np.rint(result * (1 - weight) + old * weight).astype(np.uint8)
        return Image.fromarray(result)


def verify():
    report = preflight()
    terrain = CityTerrain()
    aerial = CityOrtho()
    test = np.arange(-640, 641, 40)
    x, y = np.meshgrid(test, test)
    if not np.array_equal(terrain(x, y), terrain.pilot(x, y)):
        raise ValueError("Pilot elevation mismatch")
    for x, y in ((-480, 160), (160, -160), (640, -480)):
        if aerial.tile(x, y, 160).tobytes() != aerial.pilot.tile(x, y, 160).tobytes():
            raise ValueError("Pilot aerial mismatch")
    report.update(
        city_coverage_fraction=1.0,
        dem_pitch_m=3.25,
        naip_pitch_m=1.625,
        dem_range_m=[float(terrain.grid.min()), float(terrain.grid.max())],
        bytes=sum(t["bytes"] for t in json.loads(MANIFEST.read_text())["tiles"]),
        verified_pilot_elevations=len(test) ** 2,
        verified_pilot_images=3,
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="Download missing government tiles into a dedicated data profile",
    )
    if parser.parse_args().fetch:
        fetch()
    verify()
