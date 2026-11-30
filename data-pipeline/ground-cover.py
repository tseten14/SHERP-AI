"""Bake a visual vegetation estimate for the bundled Ann Arbor orthophoto.

Input RGB TIFF bands must be NIR, red, green (2022 USDA NAIP, geographic
bounds below). An optional Washtenaw surface cache from reality-capture.py
helps remove elevated crowns and roofs from the ground appearance.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

BOUNDS = np.array([-83.767, 42.260, -83.721, 42.294])
SIZE = 2048


def vegetation(nir, red):
    ratio = (nir - red) / np.maximum(nir + red, 1)
    return np.clip((ratio - 0.065) / 0.20, 0, 1)


def bake(source, surface_file, output):
    with Image.open(source) as image:
        if image.size != (3072, 3072) or image.mode != "RGB":
            raise ValueError("Expected the documented 3072-square NIR/red/green crop")
        bands = np.asarray(image.resize((SIZE, SIZE), Image.Resampling.BOX), dtype="f4")
    cover = vegetation(bands[:, :, 0], bands[:, :, 1])
    with np.load(surface_file) as survey:
        west, south, east, north = survey["bounds"]
        if not (BOUNDS[0] <= west < east <= BOUNDS[2] and BOUNDS[1] <= south < north <= BOUNDS[3]):
            raise ValueError("Surface cache is outside the NAIP crop")
        # Keep grid-cell centres aligned even when the two products have different resolutions.
        xs = BOUNDS[0] + (np.arange(SIZE) + .5) * (BOUNDS[2] - BOUNDS[0]) / SIZE
        ys = BOUNDS[3] - (np.arange(SIZE) + .5) * (BOUNDS[3] - BOUNDS[1]) / SIZE
        ix = np.flatnonzero((xs >= west) & (xs < east))
        iy = np.flatnonzero((ys <= north) & (ys > south))
        h, w = survey["ground"].shape
        cells = np.ix_(((north - ys[iy]) * h / (north - south)).astype(int),
                       ((xs[ix] - west) * w / (east - west)).astype(int))
        region = np.ix_(iy, ix)
        agl = (survey["surface"] - survey["ground"])[cells]
        supported = (survey["gaps"][cells] <= 1.42) & (survey["ground_distance"][cells] < 18)
        bare = supported & (agl < 1.2)
        if not bare.any():
            raise ValueError("No ground-supported samples in the survey")
        # Interpolate only near visible ground. A roof/crown does not establish what lies below it.
        distance, nearest = ndimage.distance_transform_edt(~bare, return_indices=True)
        inferred = ndimage.gaussian_filter(cover[region][tuple(nearest)], 1.4)
        weight = supported * np.clip((agl - 1.2) / 1.8, 0, 1) * np.clip((13 - distance) / 6, 0, 1)
        cover[region] += weight * (inferred - cover[region])
    image = Image.fromarray(np.uint8(np.rint(255 * (np.rint(cover * 31) / 31))))
    image.save(output, "WEBP", lossless=True, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("nir_red_green_tiff", "surface_cache", "output"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    bake(args.nir_red_green_tiff, args.surface_cache, args.output)
