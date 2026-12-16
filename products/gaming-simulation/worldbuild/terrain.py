"""Sample the local metric DEM at four-metre spacing for Terrain3D region import."""

import json
import numpy as np
from geography import DATA, Terrain


def run():
    folder = DATA / "terrain"
    folder.mkdir(exist_ok=True)
    axis = np.arange(512) * 4
    x, y = np.meshgrid(-800 + axis, 800 - axis)
    (Terrain()(x, y) - 240).astype("<f4").tofile(folder / "elevation.f32")
    (folder / "grid.json").write_text(
        json.dumps(dict(width=512, height=512, x=-800, north=800, spacing=4, base=240))
    )


if __name__ == "__main__":
    run()
