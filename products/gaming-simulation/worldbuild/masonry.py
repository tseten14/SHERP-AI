"""Bake five original 3.2 metre repeating surface maps outside the repository.

RGB8 data, no transfer curve. R is a grayscale reflectance multiplier centred
on 0.65. Decode GB as tangent-space normal XY * 2 - 1, with green of the
normal map (B here) pointing up the image. Reconstruct positive Z in shader.
All relief and distances below use millimetres.
"""

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

from geography import DATA

SIZE = 1024
SIDE = 3200
STEP = SIDE / SIZE
AXIS = (np.arange(SIZE, dtype=np.float32) + 0.5) * STEP
X, Y = AXIS[None, :], AXIS[:, None]


def ramp(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(rng, dx, dy=None):
    """Wrapped cubic interpolation at the requested grain size, including at UV seams."""
    nx, ny = max(2, round(SIDE / dx)), max(2, round(SIDE / (dy or dx)))
    samples = rng.standard_normal((ny, nx), dtype=np.float32)
    if (ny, nx) == (SIZE, SIZE):
        return samples
    return zoom(
        samples, (SIZE / ny, SIZE / nx), mode="grid-wrap", grid_mode=True, order=3
    )


def courses(rng, rows, columns, *, stagger=0.5, jitter=0, warp=0, headers=False):
    """Signed layout in course coordinates with shared edges between neighbouring units."""
    x = X + 183
    y = Y + 71
    if warp:
        x = x + warp * (noise(rng, 190) + 0.45 * noise(rng, 26))
        y = y + warp * (noise(rng, 270, 120) + 0.55 * noise(rng, 31))
    row = np.floor(y * rows / SIDE).astype(int) % rows
    v = y % (SIDE / rows)
    n = np.where((row % 6 == 0) & headers, columns * 2, columns)
    u = x * n / SIDE + row * stagger
    pitch = SIDE / n
    # A variable-width joint belongs to both neighbours. Address it modulo the row.
    shift = rng.uniform(-jitter, jitter, (rows, columns * 2)).astype(np.float32)
    i = np.floor(u).astype(int)
    i += np.where(
        u - i < shift[row, i % n],
        -1,
        np.where(u - i >= 1 + shift[row, (i + 1) % n], 1, 0),
    )
    left = (pitch * (u - i - shift[row, i % n])).astype(np.float32)
    right = (pitch * (1 + i - u + shift[row, (i + 1) % n])).astype(np.float32)
    variation = rng.standard_normal(shift.shape, dtype=np.float32)[row, i % n]
    return np.minimum(left, right), v, variation


def masonry(rng, stone):
    if stone:
        rows = 10
        edge, v, block = courses(rng, rows, 5, jitter=0.22, warp=1.35)
    else:
        rows = 48
        edge, v, block = courses(rng, rows, 16, jitter=0.025, warp=1.15, headers=True)
    # A shallow bevel and eroded corners catch raking light across mortar joints.
    yedge = np.minimum(v, SIDE / rows - v)
    aggregate = noise(rng, STEP)
    pores = noise(rng, 9)
    chipped = np.maximum(0, pores - 0.9) ** 2
    distance = np.minimum(edge, yedge) - 0.5 * np.maximum(
        0, 10 - np.maximum(edge, yedge)
    )
    distance += 0.7 * aggregate - 1.7 * chipped
    mask = ramp(2, 7, distance)
    bevel = ramp(2, 10 if stone else 8, distance)
    if stone:
        # Bedded limestone with a dressed margin around the picked centre.
        vein = noise(rng, 170, 25) + 0.35 * noise(rng, 50, 8)
        tool = ramp(13, 21, distance)
        surface = 0.064 * block + 0.035 * vein + 0.028 * pores + 0.032 * aggregate
        surface += 0.045 * (1 - tool) - 0.11 * ramp(1.35, 2.4, vein)
        relief = 6.7 + 1.3 * block + tool * (1.1 * pores + 0.6 * vein)
        mortar = -0.11
    else:
        # Kiln variation and fine vertical drag in the fired face.
        drag = noise(rng, 5, 34)
        surface = (
            0.088 * block
            + 0.046 * noise(rng, 41, 22)
            + 0.031 * drag
            + 0.045 * aggregate
        )
        relief = 5.8 + 1.05 * block + 0.56 * drag + 0.47 * pores
        mortar = 0.115
    # Recessed contact band, weathered sand and granular surface pits.
    albedo = mask * surface + (1 - mask) * (mortar + 0.052 * aggregate)
    albedo -= 0.16 * np.exp(-(((distance - 3.8) / 2.5) ** 2)) + 0.077 * np.minimum(
        2, chipped
    )
    return albedo, bevel * relief + 0.49 * aggregate - 0.81 * np.minimum(3, chipped)


def siding(rng):
    rows = 22
    edge, v, board = courses(rng, rows, 1, jitter=0.44, warp=0.6)
    grain = noise(rng, 190, 7) + 0.6 * noise(rng, 45, 4)
    weather = noise(rng, 16, 95)
    lap = v / (SIDE / rows)
    seam = 1 - ramp(0.6, 4.8, edge)
    # The bottom lip projects over the upper edge of the next clapboard.
    shade = np.exp(-v / 6.5)
    albedo = 0.045 * board + 0.026 * grain + 0.020 * weather + 0.018 * noise(rng, STEP)
    albedo -= 0.34 * shade + 0.20 * seam + 0.075 * ramp(0.96, 1, lap)
    lip = 10 * (lap - ramp(0.97, 1, lap))
    return albedo, lip + 0.43 * grain + 0.21 * weather - 3.7 * seam


def panel(rng):
    edge, v, slab = courses(rng, 4, 3, stagger=0)
    yedge = np.minimum(v, 800 - v)
    joint = np.minimum(edge, yedge)
    # Flush precast cladding. Keep the sealant and recessed fixing heads distinct.
    fixing = np.hypot(edge - 42, yedge - 42)
    head = 1 - ramp(5, 8, fixing)
    chamfer = ramp(4, 12, joint)
    run = noise(rng, 16, 320)
    grain = noise(rng, STEP)
    albedo = 0.038 * slab + 0.026 * grain + 0.02 * run + 0.021 * noise(rng, 70)
    albedo -= 0.33 * (1 - ramp(4, 7, joint)) + 0.12 * head
    albedo -= 0.052 * np.exp(-v / 54) * np.maximum(0, run + 1)
    return albedo, chamfer * (7 + 0.7 * slab) + 0.23 * grain - 2.6 * head


def shingles(rng):
    rows = 24
    edge, v, tab = courses(rng, rows, 14, stagger=0.43, jitter=0.15, warp=0.52)
    granules = noise(rng, STEP)
    course = SIDE / rows
    # Laminated tabs vary in length. The undercourse shows through the cutouts.
    lip = course - v
    notch = ramp(0.25, 1.5, tab) * 14
    tongue = ramp(1, 5, edge) * ramp(notch, notch + 4, lip)
    albedo = 0.078 * tab + 0.085 * granules + 0.045 * noise(rng, 14)
    albedo -= 0.22 * (1 - tongue) + 0.18 * np.exp(-v / 17)
    return albedo, tongue * (3.3 + 2.8 * v / course) + 0.57 * granules


RECIPES = {
    "brick": (1709, lambda r: masonry(r, False)),
    "ashlar": (1710, lambda r: masonry(r, True)),
    "siding": (1711, siding),
    "panel": (1712, panel),
    "shingles": (1713, shingles),
}


def bake(name):
    seed, recipe = RECIPES[name]
    rng = np.random.default_rng(seed)
    albedo, height = recipe(rng)
    albedo += 0.018 * noise(rng, 320) + 0.013 * noise(rng, 92, 210)
    albedo = np.clip(albedo - np.mean(albedo) + 0.65, 0.08, 0.98)
    # Smooth only the microrelief and take central differences across the wrap.
    z = gaussian_filter(height, 0.54, mode="wrap")
    nx = (np.roll(z, 1, axis=1) - np.roll(z, -1, axis=1)) / (2 * STEP)
    ny = (np.roll(z, -1, axis=0) - np.roll(z, 1, axis=0)) / (2 * STEP)
    scale = 0.5 / np.sqrt(1 + nx * nx + ny * ny)
    rgb = np.stack((albedo, 0.5 + nx * scale, 0.5 + ny * scale), axis=-1)
    return np.rint(255 * rgb).astype(np.uint8)


if __name__ == "__main__":
    destination = DATA / "city-build"
    destination.mkdir(parents=True, exist_ok=True)
    for material in RECIPES:
        data = bake(material)
        Image.fromarray(data).save(destination / (material + ".png"))
        print(material, round(data[:, :, 0].mean() / 255, 4))
