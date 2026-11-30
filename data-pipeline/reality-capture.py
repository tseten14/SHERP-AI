"""Bake a geographic NAIP crop and sparse 3DEP surface samples. See CAPTURE.md.

Offline dependencies: numpy scipy pyproj pillow laspy[lazrs]. A nodes.json from
downloadLidar identifies the exact LASzip hierarchy to process, not arbitrary
files in a working cache. No municipal tree inventory is redistributed here.
"""

import argparse
import hashlib
import json
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import laspy
import numpy as np
from PIL import Image
from pyproj import Transformer, Geod
from scipy import ndimage

SOURCE = (
    "https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2022_CONUS/ImageServer"
)
EPT = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019"
WIDTH, HEIGHT = 1024, 896


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def download_image(cache, bounds):
    args = dict(
        bbox=",".join(map(str, bounds)),
        bboxSR=4326,
        imageSR=4326,
        size="3072,2688",
        adjustAspectRatio="false",
        format="jpg",
        f="pjson",
    )
    path = cache / (
        "naip-" + hashlib.sha256(urlencode(args).encode()).hexdigest()[:16] + ".jpg"
    )
    if not path.exists():
        with urlopen(
            SOURCE + "/exportImage?" + urlencode(args), timeout=120
        ) as response:
            meta = json.load(response)
        extent = meta["extent"]
        if extent["spatialReference"]["wkid"] != 4326 or not np.allclose(
            [extent[k] for k in ("xmin", "ymin", "xmax", "ymax")],
            bounds,
            atol=1e-9,
            rtol=0,
        ):
            raise ValueError("Imagery provider changed the requested grid")
        with urlopen(meta["href"], timeout=90) as response:
            data = response.read()
        path.write_bytes(data)
    image = Image.open(path).convert("RGB")
    if image.size != (3072, 2688):
        raise ValueError("Unexpected imagery dimensions")
    return image, digest(path)


def build(cache, output, canopy_bounds, surface_cache=None):
    start = time.perf_counter()
    manifest = json.loads((cache / "nodes.json").read_text())
    bounds = manifest["bounds"]
    west, south, east, north = bounds
    if not (
        west <= canopy_bounds[0] < canopy_bounds[2] <= east
        and south <= canopy_bounds[1] < canopy_bounds[3] <= north
    ):
        raise ValueError("Canopy output must be inside the LiDAR query")
    project = Transformer.from_crs(3857, 4326, always_xy=True)
    mercator = Transformer.from_crs(4326, 3857, always_xy=True)
    wx, sy, ex, ny = mercator.transform_bounds(*bounds)
    image, jpeg_hash = download_image(cache, bounds)
    rgb = np.asarray(image)
    output.mkdir(exist_ok=True, parents=True)
    image.save(output / "naip.webp", quality=87, method=6)
    ground = np.full((HEIGHT, WIDTH), np.inf, dtype=np.float32)
    surface = np.full_like(ground, -np.inf)
    crowns = []
    total = 0
    inputs = hashlib.sha256()
    for node in manifest["inventory"]:
        path = cache / "ept-data" / (node["key"] + ".laz")
        inputs.update(digest(path).encode())
        points = laspy.read(path)
        x, y = np.asarray(points.x), np.asarray(points.y)
        valid = (
            (x >= wx)
            & (x < ex)
            & (y > sy)
            & (y <= ny)
            & ~np.asarray(points.withheld, dtype=bool)
        )
        classes = np.asarray(points.classification)
        valid &= np.isin(classes, [1, 2, 3, 4, 5, 6])
        total += int(valid.sum())
        if not valid.any():
            continue
        lon, lat = project.transform(x[valid], y[valid])
        col = np.clip(((lon - west) / (east - west) * WIDTH).astype(int), 0, WIDTH - 1)
        row = np.clip(
            ((north - lat) / (north - south) * HEIGHT).astype(int), 0, HEIGHT - 1
        )
        z = np.asarray(points.z)[valid]
        c = classes[valid]
        bare = c == 2
        np.minimum.at(ground, (row[bare], col[bare]), z[bare])
        first = np.asarray(points.return_number)[valid] == 1
        np.maximum.at(surface, (row[first], col[first]), z[first])
        # Multi-return pulses or an explicit vegetation label are canopy candidates.
        # The engine applies the final spatial association against individual mapped trees.
        many = np.asarray(points.number_of_returns)[valid] > 1
        take = (
            ((many & (c == 1)) | np.isin(c, [3, 4, 5]))
            & (lon >= canopy_bounds[0])
            & (lon < canopy_bounds[2])
            & (lat >= canopy_bounds[1])
            & (lat < canopy_bounds[3])
        )
        if take.any():
            crowns.append(
                np.column_stack([lon[take], lat[take], z[take], row[take], col[take]])
            )
    if not crowns or not np.isfinite(ground).any():
        raise ValueError("Insufficient returns")
    geod = Geod(ellps="WGS84")
    mid = (south + north) / 2
    dx = geod.inv(west, mid, east, mid)[2] / WIDTH
    dz = geod.inv(west, south, west, north)[2] / HEIGHT
    distances, indices = ndimage.distance_transform_edt(
        ~np.isfinite(ground), sampling=(dz, dx), return_indices=True
    )
    ground = ground[tuple(indices)]
    # Bounded nearest-neighbour fill across sub-cell sampling gaps only.
    gaps, ix = ndimage.distance_transform_edt(
        ~np.isfinite(surface), return_indices=True
    )
    surf = ndimage.median_filter(surface[tuple(ix)], size=3)
    if surface_cache:
        np.savez_compressed(
            surface_cache,
            bounds=bounds,
            surface=surf,
            ground=ground,
            gaps=gaps,
            ground_distance=distances,
        )
    zsouth, xeast = np.gradient(surf, dz, dx)
    finite = (
        (gaps <= 1.42)
        & (surf - ground > 2.5)
        & (distances < 45)
        & (np.hypot(xeast, zsouth) < 1.3)
    )
    # Never interpret a neighbouring roof edge or isolated elevated return as a plane.
    finite &= (ndimage.maximum_filter(surf, 3) - ndimage.minimum_filter(surf, 3)) < 3.5
    tile = np.zeros((HEIGHT, WIDTH, 3), dtype=np.uint8)
    for channel, slope in enumerate([-xeast, -zsouth]):
        tile[:, :, channel] = np.where(
            finite, np.clip(slope / 1.5 * 0.5 + 0.5, 0, 1) * 255, 128
        )
    tile[:, :, 2] = finite * 255
    Image.fromarray(tile).save(output / "roof-slope.png", optimize=True)
    arr = np.vstack(crowns)
    lon, lat, z, row, col = arr.T
    row, col = row.astype(int), col.astype(int)
    agl = z - ground[row, col]
    keep = (agl > 2.4) & (agl < 38) & (distances[row, col] < 18)
    lon, lat, agl = lon[keep], lat[keep], agl[keep]
    # Aggregate into 0.65 m horizontal / vertical voxels. Keep a real return per occupied cell.
    x = (lon - canopy_bounds[0]) * WIDTH * dx / (east - west)
    s = (canopy_bounds[3] - lat) * HEIGHT * dz / (north - south)
    _, unique = np.unique(
        np.floor(np.column_stack([x, s, agl]) / 0.65).astype("i4"),
        axis=0,
        return_index=True,
    )
    lon, lat, agl = lon[unique], lat[unique], agl[unique]
    tex_x = np.clip(
        ((lon - west) / (east - west) * rgb.shape[1]).astype(int), 0, rgb.shape[1] - 1
    )
    tex_y = np.clip(
        ((north - lat) / (north - south) * rgb.shape[0]).astype(int),
        0,
        rgb.shape[0] - 1,
    )
    packed = np.zeros(
        len(lon),
        dtype=[("u", "<u2"), ("v", "<u2"), ("height_cm", "<u2"), ("rgb", "u1", (3,))],
    )
    packed["u"] = np.rint(
        65535 * (lon - canopy_bounds[0]) / (canopy_bounds[2] - canopy_bounds[0])
    )
    packed["v"] = np.rint(
        65535 * (canopy_bounds[3] - lat) / (canopy_bounds[3] - canopy_bounds[1])
    )
    packed["height_cm"] = np.rint(100 * agl)
    packed["rgb"] = rgb[tex_y, tex_x]
    (output / "canopy.bin").write_bytes(packed.tobytes())
    stats = dict(
        bounds=bounds,
        canopyBounds=canopy_bounds,
        imageryGrid=list(image.size),
        lidarGrid=[WIDTH, HEIGHT],
        cellMetres=[round(dx, 3), round(dz, 3)],
        ept=EPT,
        imagerySource=SOURCE,
        inputLazFileCount=len(manifest["inventory"]),
        inputLazAggregateSha256=inputs.hexdigest(),
        sourceJpegSha256=jpeg_hash,
        eligibleLidarReturns=total,
        validSlopeCells=int(finite.sum()),
        candidateCanopyReturns=len(lon),
        assets={
            name: digest(output / name)
            for name in ["naip.webp", "canopy.bin", "roof-slope.png"]
        },
    )
    (output / "manifest.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(json.dumps(stats))
    print("Seconds", round(time.perf_counter() - start, 2))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("cache", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument(
        "--canopy-bounds",
        nargs=4,
        type=float,
        default=[-83.7419, 42.2747, -83.7352, 42.2796],
    )
    p.add_argument(
        "--surface-cache",
        type=Path,
        help="Optional intermediate DSM for landmark reconstruction",
    )
    args = p.parse_args()
    build(args.cache, args.output, args.canopy_bounds, args.surface_cache)
