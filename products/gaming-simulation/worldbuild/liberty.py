"""Bake the Liberty pilot into an independent full-city profile, in local metres."""

import json

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from shapely import box, orient_polygons
from shapely.geometry import shape

from build import building_height
from city_landmarks import CELLS, Wall, IRON, BONE, BRASS
from geography import Terrain, DATA, REPO


def shopfront(wall, fabric, bays, height):
    """An inferred framed display, individual reveals, valances and canopy supports."""
    for u, span in bays:
        for side in [-1, 1]:
            x = u + side * (span / 2 - 0.065)
            wall.part(x, 1.59, 0.305, 0.12, 2.64, 0.38, IRON, "metal")
            wall.part(x, 1.59, 0.506, 0.018, 2.61, 0.02, BRASS, "metal")
            wall.part(x, height - 0.24, 0.77, 0.036, 0.036, 0.98, IRON, "metal")
        wall.part(u, 0.33, 0.26, span, 0.24, 0.47, BONE)
        wall.part(u, 0.47, 0.31, span, 0.055, 0.52, IRON, "metal")
        for i in range(10):
            wall.part(
                u, height - 0.024 * i, 0.42 + 0.092 * i, span, 0.054, 0.102, fabric
            )
        wall.part(u, height - 0.30, 1.273, span, 0.154, 0.044, fabric)
        wall.part(u, height - 0.37, 1.30, span, 0.019, 0.013, BONE)
        wall.part(u, height - 0.35, 0.59, span * 0.66, 0.026, 0.042, "ffdf95", "lamp")
        # Solid transom and inset vertical divisions leave the existing glazing visible.
        wall.part(u, 2.18, 0.35, span, 0.062, 0.15, IRON, "metal")
        for k in range(1, 4):
            wall.part(
                u + (k / 4 - 0.5) * span, 2.4, 0.34, 0.036, 0.42, 0.12, IRON, "metal"
            )


def bake(out):
    terrain = Terrain()
    evidence = json.loads(
        (REPO / "apps/web/public/realworld/capture/building-evidence.json").read_text()
    )
    region = box(-566, -50, -346, 480)
    surface = Image.new("F", (440, 1060), -100)
    draw = ImageDraw.Draw(surface)
    count = 0
    for row in json.loads((DATA / "inventory.json").read_text())["features"]:
        if row["kind"] != "building":
            continue
        footprint = orient_polygons(shape(row["geometry"]))
        if not region.intersects(footprint) or footprint.geom_type != "Polygon":
            continue
        center = footprint.representative_point()
        roof = (
            float(terrain(center.x, center.y))
            - 240
            + building_height(row, footprint, evidence)
        )
        points = list(footprint.exterior.coords)
        draw.polygon([((x + 566) * 2, (y + 50) * 2) for x, y in points], fill=roof)
        count += 1
        if row["id"] in ("way/488659508", "way/493526513"):
            fritz = row["id"] == "way/488659508"
            a, b = np.array(points[3:5] if fritz else points[1:3])
            wall = Wall(a, b, float(terrain(*((a + b) / 2))) - 240, roof)
            assert wall.n[0] < -0.97
            n = max(3, round(wall.w / 4))
            pitch = (wall.w - 0.6) / n
            bays = [(0.30 + (k + 0.5) * pitch, pitch - 0.24) for k in range(n)]
            shopfront(
                wall, "772b25" if fritz else "254642", bays, 2.68 if fritz else 2.86
            )
            print(row["id"], wall.a, wall.w, wall.base, n)
    (out / "fronts.json").write_text(json.dumps(dict(CELLS)))
    # Integrate the cosine-weighted visible sky over azimuth, using the tallest
    # blocker per ray. Nearby blocked directions receive diffuse masonry fill.
    j, i = np.mgrid[0:800, 0:192]
    x = i * 0.5 - 504 + 0.25
    y = j * 0.5 + 0.25
    ground = terrain(x, y) - 240
    heights = np.asarray(surface)
    sky = np.zeros_like(x)
    bounce = np.zeros_like(x)
    for angle in np.arange(32) * np.pi / 16:
        slope = np.zeros_like(x)
        distance = np.zeros_like(x)
        for step in [1, 2, 3, 5, 8, 12, 16, 22, 30, 40, 52, 68, 88, 98]:
            h = heights[
                j + 100 + round(step * np.sin(angle)),
                i + 124 + round(step * np.cos(angle)),
            ]
            rise = (h - ground - 0.45) / (step * 0.5)
            distance[rise > slope] = step * 0.5
            slope = np.maximum(slope, rise)
        openness = 1 / (1 + slope**2)
        sky += openness / 32
        bounce += (1 - openness) * np.exp(-distance / 25) * 0.31 / 32
    # A broad grade mask constrains the wet film, alongside the existing tyre/gutter maps.
    grade = np.hypot(*np.gradient(ground, 0.5))
    data = np.stack([sky, bounce, np.clip(1 - grade * 14, 0, 1)], axis=2)
    Image.fromarray(np.rint(data * 255).astype("uint8")).filter(
        ImageFilter.GaussianBlur(1.2)
    ).save(out / "horizon.png")
    print("Blockers", count, "sky range", sky.min(), sky.max())


if __name__ == "__main__":
    if (DATA.parent / ".installed").exists():
        raise SystemExit("Use a separate uninstalled profile")
    bake(DATA / "city-build")
