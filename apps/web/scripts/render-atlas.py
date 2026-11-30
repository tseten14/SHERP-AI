"""Render the homepage street/tree plate from the packaged Ann Arbor inventory."""
import json
import math
import sqlite3
from pathlib import Path

from PIL import Image, ImageDraw

WEB = Path(__file__).resolve().parents[1]
SIZE = (1440, 840)
CENTER = (-83.743, 42.281)
SPAN_METERS = 3800
scale = SIZE[0] / SPAN_METERS
east = math.cos(math.radians(CENTER[1])) * 111_320
north = 111_320


def project(point):
    return (round(SIZE[0] / 2 + (point[0] - CENTER[0]) * east * scale),
            round(SIZE[1] / 2 - (point[1] - CENTER[1]) * north * scale))


def render():
    image = Image.new("RGB", SIZE, "#193536")
    draw = ImageDraw.Draw(image)
    dx, dy = SPAN_METERS / (2 * east), SIZE[1] / (2 * scale * north)
    query = """
        SELECT class, subclass, feature FROM object_bounds b JOIN objects o ON o.rowid=b.id
        WHERE b.maxx>=? AND b.minx<=? AND b.maxy>=? AND b.miny<=?
        AND class IN ('ground','waterways')
        UNION ALL
        SELECT class, subclass, feature FROM objects
        WHERE class='greenery' AND subclass='tree'
        AND json_extract(feature,'$.geometry.coordinates[0]') BETWEEN ? AND ?
        AND json_extract(feature,'$.geometry.coordinates[1]') BETWEEN ? AND ?
    """
    roads = []
    with sqlite3.connect(f"file:{WEB}/map-data/ann-arbor.mbtiles?mode=ro", uri=True) as db:
        bounds = (CENTER[0]-dx, CENTER[0]+dx, CENTER[1]-dy, CENTER[1]+dy)
        for cls, sub, feature in db.execute(query, bounds + bounds):
            geometry = json.loads(feature)["geometry"]
            if cls == "greenery" and sub == "tree" and geometry["type"] == "Point":
                x, y = project(geometry["coordinates"])
                draw.ellipse((x-2, y-2, x+2, y+2), fill="#75ab91")
            elif geometry["type"] == "LineString":
                major = sub in ("trunk", "primary", "secondary", "tertiary")
                minor = sub in ("residential", "unclassified", "service")
                color, width = ("#e1b178", 4) if major else ("#9aafa4", 2) if minor else ("#4d6e70", 1)
                roads.append((width, color, [project(pt) for pt in geometry["coordinates"]]))
    for width, color, line in sorted(roads, key=lambda item: item[0]):
        if len(line) > 1:
            draw.line(line, fill=color, width=width)
    image.save(WEB / "public/art/ann-arbor-inventory.webp", lossless=True)


if __name__ == "__main__":
    render()
