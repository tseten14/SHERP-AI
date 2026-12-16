"""Resample the two locally staged NAIP exports onto exact UTM chunk boundaries."""

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
from geography import INVERSE, ORIGIN, REPO


class Orthophoto:
    def __init__(self):
        source = REPO / "apps/web/public/realworld"
        self.layers = [
            (np.asarray(Image.open(source / name).convert("RGB")), bounds)
            for name, bounds in [
                ("ann-arbor-naip-2024.webp", (-83.767, 42.260, -83.721, 42.294)),
                ("capture/naip-2024.webp", (-83.753, 42.272, -83.733, 42.285)),
            ]
        ]

    def tile(self, x, y, metres, pixels=256):
        axis = (np.arange(pixels) + 0.5) * metres / pixels
        east, north = np.meshgrid(x + axis, y + metres - axis)
        lon, lat = INVERSE.transform(east + ORIGIN[0], north + ORIGIN[1])
        result = np.zeros((pixels, pixels, 3), dtype=np.uint8)
        for raster, (w, s, e, n) in self.layers:
            mask = (lon >= w) & (lon <= e) & (lat >= s) & (lat <= n)
            row = (n - lat[mask]) * raster.shape[0] / (n - s) - 0.5
            col = (lon[mask] - w) * raster.shape[1] / (e - w) - 0.5
            for channel in range(3):
                result[:, :, channel][mask] = map_coordinates(
                    raster[:, :, channel], [row, col], order=1, mode="nearest"
                )
        return Image.fromarray(result)
