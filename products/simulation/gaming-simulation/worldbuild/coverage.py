"""Plot the prepared Ann Arbor pilot with no network or web dependencies.

From products/simulation/gaming-simulation, run "$SHERPAI_GAME_DATA/envs/world/bin/python"
worldbuild/coverage.py after the city and Free Roam bakes. Requires the macOS
Avenir Next font and the existing worldbuild environment.
"""

from collections import Counter
from functools import cache
import json
import math

from PIL import Image, ImageDraw, ImageFont
from shapely import get_parts, union_all
from shapely.geometry import box, shape

from geography import BOUNDS, CLIP, DATA, ORIGIN


@cache
def font(size, weight):
    return ImageFont.truetype(
        "/System/Library/Fonts/Avenir Next.ttc", size, index=weight
    )


def plot():
    def read(name):
        return json.loads((DATA / f"{name}.json").read_text())

    city, roam, inventory, network = map(
        read, ("world", "free-roam", "inventory", "network")
    )
    if (
        city["cityPack"] != roam["cityPack"]
        or city["crs"] != "EPSG:32617"
        or inventory["crs"] != city["crs"]
        or tuple(inventory["bounds"]) != BOUNDS
        or any(math.dist(src["origin"], ORIGIN) > 0.001 for src in (inventory, city))
    ):
        raise ValueError(
            "Rebuild matching Ann Arbor inventory, city and Free Roam catalogs"
        )

    cells = {}
    side = city["cell"]
    for key, chunk in city["chunks"].items():
        x, y = chunk["origin"]
        cells[key] = box(x, y, x + side, y + side)
    frame = union_all(list(cells.values()))
    if not frame.covers(CLIP):
        raise ValueError("Streaming grid does not cover the inventory")
    west, south, east, north = frame.bounds
    scale = min(1760 / (east - west), 1280 / (north - south))
    left, top = 60, 188

    def point(x, y):
        return round(left + (x - west) * scale), round(top + (north - y) * scale)

    def coords(ring):
        return [point(x, y) for x, y in ring.coords]

    ink, paper, muted = "#122E3C", "#FBFAF6", "#42606B"
    footprint, road, path, grid = "#8DBEB8", "#154559", "#B3B8A5", "#A2B7B6"
    highlight, border, margin = "#B83821", "#CF562D", "#DFE8E9"
    canvas = Image.new("RGB", (2400, 1590), paper)
    draw = ImageDraw.Draw(canvas)

    def label(x, y, message, size=25, weight=5, color=ink, anchor="lm", halo=0):
        draw.text(
            (x, y),
            message,
            font=font(size, weight),
            fill=color,
            anchor=anchor,
            stroke_width=halo,
            stroke_fill=paper,
        )

    label(left, 52, "SHERPAI    /    GAMING SIMULATION", 23, 0, highlight)
    label(left, 115, "Ann Arbor, Michigan", 65, 0)
    label(1818, 121, "Downtown and Central Campus", 36, 5, muted, "rm")
    label(1890, 52, "FREE ROAM", 23, 0, highlight)
    label(1890, 116, "World coverage", 49, 0)
    draw.rectangle((point(west, north), point(east, south)), margin)
    draw.polygon(coords(CLIP.exterior), paper)

    buildings = []
    landmarks = {}
    for feature in inventory["features"]:
        if feature["kind"] != "building":
            continue
        building = shape(feature["geometry"])
        buildings.append(building)
        if name := feature["tags"].get("name"):
            landmarks[name] = building
        for polygon in get_parts(building):
            draw.polygon(coords(polygon.exterior), footprint)
            for courtyard in polygon.interiors:
                draw.polygon(coords(courtyard), paper)

    # A graph edge contributes its centreline length once, irrespective of lane count.
    lengths = Counter()
    for mode, color, width in (("walk", path, 2), ("motor", road, 6)):
        for edge in network["edges"]:
            if edge["mode"] != mode:
                continue
            line = [point(*network["nodes"][edge[k]]) for k in ("a", "b")]
            draw.line(line, color, width)
            lengths[mode] += edge["length_m"]

    counts = Counter()
    for geom in cells.values():
        draw.line(coords(geom.exterior), grid, 1)
        category = (
            "Full"
            if CLIP.covers(geom)
            else "Partial"
            if geom.intersects(CLIP)
            else "Outside"
        )
        counts[category] += 1
    draw.line(coords(CLIP.exterior), border, 4)

    # The landmark catalog references camera roads. Find the actual target geometries.
    def street(name):
        return union_all(
            [
                shape(f["geometry"])
                for f in inventory["features"]
                if f["kind"] == "road" and f["tags"].get("name") == name
            ]
        )

    landmarks["Main Street at Liberty"] = street("South Main Street").intersection(
        street("East Liberty Street")
    )
    for landmark in read("landmarks"):
        geom = landmarks[landmark["name"]]
        x, y = point(*geom.centroid.coords[0])
        draw.ellipse((x - 13, y - 13, x + 13, y + 13), highlight, paper, 4)
        label(x + 22, y, landmark["name"], 26, 0, ink, halo=4)

    label(1890, 216, f"{CLIP.area / 1e6:.3f} km²", 46, 0)
    label(1890, 269, "Mapped area", 26, 5, muted)
    # The arrow points to grid north, consistent with EPSG:32617.
    label(2290, 200, "N", 22, 0, ink, "mm")
    draw.polygon([(2290, 222), (2268, 286), (2290, 273), (2312, 286)], ink)
    for i, (color, text, width) in enumerate(
        [
            (border, "Source boundary", 5),
            (footprint, f"{len(buildings):,} building footprints", 22),
            (road, f"{lengths['motor'] / 1000:.1f} km of streets", 7),
            (path, f"{lengths['walk'] / 1000:.1f} km of paths", 4),
            (grid, f"{len(cells)} streaming cells, {side:g} m each", 2),
        ]
    ):
        y = 360 + 62 * i
        draw.line((1890, y, 1940, y), color, width)
        label(1960, y, text, 25)
    draw.line((1890, 690, 2340, 690), grid, 2)
    label(1890, 750, "Grid coverage", 34, 0)
    for i, category in enumerate(("Full", "Partial", "Outside")):
        y = 825 + 55 * i
        label(1890, y, category, 27)
        label(2338, y, str(counts[category]), 27, 0, ink, "rm")
    label(1890, 1012, f"{len(roam['navigation'])} cells have navigation meshes.", 25, 2)
    label(1890, 1055, "Street lengths include service roads.", 24, 5, muted)
    label(1890, 1095, "Paths include steps and cycleways.", 24, 5, muted)
    draw.line((1890, 1160, 2340, 1160), grid, 2)
    w, s, e, n = BOUNDS
    label(1890, 1218, f"{s:.4f}° N   –   {n:.4f}° N", 26)
    label(1890, 1260, f"{abs(w):.4f}° W   –   {abs(e):.4f}° W", 26)
    label(1890, 1310, "UTM zone 17N  ·  Grid north", 23, 5, muted)
    for i in range(4):
        start = 1890 + i * scale * 100
        draw.rectangle(
            (start, 1392, start + 100 * scale, 1408),
            ink if i % 2 == 0 else paper,
            ink,
            2,
        )
    for metres in (0, 200, 400):
        label(
            1890 + metres * scale,
            1442,
            "400 m" if metres == 400 else str(metres),
            23,
            2,
            ink,
            "mm",
        )
    draw.line((60, 1510, 2340, 1510), grid, 1)
    label(
        60,
        1550,
        "Map data © OpenStreetMap contributors   ·   ODbL 1.0   ·   www.openstreetmap.org/copyright",
        23,
        5,
        muted,
    )
    label(2340, 1550, f"Local bake   /   {city['cityPack'][5:17]}", 23, 5, muted, "rm")
    output = DATA.parent / "profiles/phase5-stage/coverage.png"
    output.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(output)
    print(output)
    print(f"{CLIP.area / 1e6:.6f} km², {dict(counts)}, {len(buildings):,} buildings")


if __name__ == "__main__":
    plot()
