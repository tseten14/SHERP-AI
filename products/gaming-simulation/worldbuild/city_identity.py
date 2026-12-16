"""Offline per-footprint evidence for the city mesh baker.

Run with the world Python and SHERPAI_GAME_DATA set to a prepared city profile
for aggregate coverage. The lookup lives in memory only. Never ship the municipal
cache, individual records or the joined lookup. City GIS is local evaluation only,
with no catalog license specified (docs/real-estate/DATA_SOURCES.md). OSM is
© OpenStreetMap contributors, ODbL 1.0. Survey and photo notes are in
docs/reality-plus/geography.md and realworld/capture/campus-facades-license.txt.
"""

from collections import Counter
import json
import re
import sqlite3

import numpy as np
from PIL import Image, ImageColor
from scipy.ndimage import binary_erosion
import shapely as sh

from city_extent import CITY_BOUNDS, PUBLIC
from geography import DATA, INVERSE, ORIGIN, REPO, xy

CITY_DB = REPO / ".local-db/estate-city.sqlite"
SURVEYS = REPO / "apps/web/src/features/realworld/landmark-survey.json"
CAPTURE = PUBLIC / "capture"
MUNICIPAL = "City BaseMapTopoMercator 5, average above ground (ft)"
PARCEL = "City EnerGov 13, parcel context only"
LASER = "USGS 3DEP Washtenaw 2016, roof surface estimate"
PHOTO = "w_lemay, CC BY-SA 2.0, photographed stone under existing light"
# Exact IDs and bounds registered in realworld/campus-landmarks.ts.
CAMPUS = {
    "way/193357102": (
        "Burton Memorial Tower",
        [-83.738794774, 42.279385582, -83.738633841, 42.279506636],
        "carillon",
        (980, 596, 2044, 1696),
    ),
    "way/300676078": (
        "Angell Hall",
        [-83.740184158, 42.276092227, -83.73932451, 42.277438763],
        "Doric portico",
        (4, 4, 2044, 584),
    ),
}


def put(record, key, value, source):
    if value is not None and value != "":
        record[key] = value
        record["sources"][key] = source


def number(raw, low, high, *, length=True):
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(m|ft|')?", str(raw).strip())
    if match and match[2] and not length:
        return
    if match:
        value = float(match[1]) * (0.3048 if match[2] in ("ft", "'") else 1)
        if low <= value <= high:
            return round(value, 2)


def tagged(tags):
    record = {"sources": {}}
    for key, field in (
        ("kind", "building"),
        ("name", "name"),
        ("material", "building:material"),
        ("roof_shape", "roof:shape"),
        ("roof_material", "roof:material"),
        ("style", "building:architecture"),
        ("style", "architectural_style"),
    ):
        put(record, key, tags.get(field), "OSM " + field)
    for key, field in (("color", "building:colour"), ("roof_color", "roof:colour")):
        if isinstance(tags.get(field), str):
            try:
                rgb = ImageColor.getrgb(tags[field])
            except ValueError:
                continue
            if len(rgb) == 3:
                put(record, key, "#%02x%02x%02x" % rgb, "OSM " + field)
    year = re.fullmatch(r"(\d{4})(?:-\d\d){0,2}", str(tags.get("start_date", "")))
    if year and 1824 <= int(year[1]) <= 2026:
        put(record, "year", int(year[1]), "OSM start_date")
    put(
        record,
        "levels",
        number(tags.get("building:levels"), 1, 30, length=False),
        "OSM building:levels",
    )
    put(record, "height_m", number(tags.get("height"), 2.4, 100), "OSM height")
    return record


def candidates(db, field, footprints):
    """Read geometry and only the relevant fields. Work entirely in local UTM metres."""
    if field == "buildings":
        sql = """SELECT geometry, json_extract(attributes,'$.ABG_BLD_HG')
                 FROM features WHERE feed='buildings'"""
    else:
        sql = """SELECT geometry, json_extract(attributes,'$.yearbuilt'),
                 json_extract(attributes,'$.LANDUSE') FROM features WHERE feed='parcels'"""
    rows = db.execute(sql).fetchall()
    if not rows:
        return
    shapes = sh.from_geojson([row[0] for row in rows])
    shapes = sh.transform(shapes, xy, interleaved=False)
    invalid = ~sh.is_valid(shapes)
    shapes[invalid] = sh.make_valid(shapes[invalid])
    a, b = sh.STRtree(shapes).query(footprints)
    common = sh.area(sh.intersection(footprints[a], shapes[b]))
    total = sh.area(footprints[a])
    if field == "buildings":
        total += sh.area(shapes[b]) - common
    score = common / np.maximum(total, 1e-6)
    # A competing building within 0.20 of the winning IoU disqualifies the
    # match. A parcel must contain almost the entire footprint with no tie.
    ok = score >= (0.75 if field == "buildings" else 0.92)
    contenders = np.bincount(a[score >= 0.55], minlength=len(footprints))
    ok &= contenders[a] == 1
    if field == "buildings":
        ok &= np.bincount(b[ok], minlength=len(shapes))[b] == 1
    for i, j in zip(a[ok], b[ok]):
        yield i, rows[j][1:]


def municipal(records, shapes, path):
    if path is None or not path.is_file():
        return
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        for i, (year, use) in candidates(db, "parcels", shapes):
            rec = records[i]
            if use and use != "Vacant":
                put(rec, "land_use", use, PARCEL)
                if isinstance(year, int) and 1824 <= year <= 2026:
                    put(rec, "parcel_year", year, PARCEL)
        for i, (feet,) in candidates(db, "buildings", shapes):
            rec = records[i]
            if "height_m" in rec or not isinstance(feet, (int, float)):
                continue
            metres = feet * 0.3048
            limit = 100
            if rec.get("kind") in {"garage", "shed", "carport"}:
                limit = 7
            elif rec.get("kind") in {"house", "detached", "bungalow"}:
                limit = 18
            levels = rec.get("levels")
            if levels and not 2.1 * levels <= metres <= 5.5 * levels + 4:
                continue
            if 2.4 <= metres <= limit:
                put(rec, "height_m", round(metres, 2), MUNICIPAL)


def color(pixels):
    return "#%02x%02x%02x" % tuple(np.rint(np.median(pixels, axis=0)).astype(int))


def roof_sample(g, grid):
    """Median interior aerial color, never used as wall color. Exclude obvious
    canopy, shadow, edges and low-coverage roofs as in building-evidence.py."""
    west, _, east, north = CITY_BOUNDS
    pitch = (east - west) / grid.shape[1]
    x0, y0 = west - ORIGIN[0], north - ORIGIN[1]
    w, s, e, n = g.bounds
    a, b = int((w - x0) / pitch), int((e - x0) / pitch) + 1
    c, d = int((y0 - n) / pitch), int((y0 - s) / pitch) + 1
    if (
        a < 0
        or c < 0
        or b > grid.shape[1]
        or d > grid.shape[0]
        or min(b - a, d - c) < 3
    ):
        return
    inside = sh.contains_xy(
        g,
        x0 + (np.arange(a, b) + 0.5) * pitch,
        y0 - (np.arange(c, d)[:, None] + 0.5) * pitch,
    )
    rgb = grid[c:d, a:b][binary_erosion(inside)].astype(np.float32)
    if len(rgb) < 12:
        return
    r, green, blue = rgb.T
    leafy = (green > 1.06 * r) & (green > 1.06 * blue) & (green - r > 8)
    kept = rgb[(rgb.sum(axis=1) >= 138) & (rgb.min(axis=1) <= 245) & ~leafy]
    if len(kept) >= max(12, 0.6 * len(rgb)):
        return color(kept)


def registered(record, fid, g, rows, surveys, atlas):
    key = "osm/" + fid
    if key not in rows and key not in surveys and fid not in CAMPUS:
        return
    geom = sh.transform(
        g,
        lambda x, y: INVERSE.transform(x + ORIGIN[0], y + ORIGIN[1]),
        interleaved=False,
    )
    bounds = np.array(geom.bounds)
    row = rows.get(key)
    year = record.get("year", record.get("parcel_year", 0))
    if (
        row
        and max(abs(bounds * 1e5 - row[:4])) <= 1.35
        and abs(geom.area * 82488 * 111087 / row[4] - 1) < 0.04
    ):
        if "roof_color" not in record and year <= 2022:
            put(record, "roof_color", "#" + row[5], "USDA NAIP 2022 roof interior")
        if (
            len(row) == 9
            and year <= 2016
            and record["sources"].get("height_m") != "OSM height"
        ):
            put(record, "height_m", number(row[7], 2.4, 100), LASER)
    survey = surveys.get(key)
    if survey and year <= 2016 and g.geom_type == "Polygon":
        outline = sh.transform(sh.Polygon(survey["outline"]), xy, interleaved=False)
        if (
            abs(g.area / outline.area - 1) < 0.025
            and g.hausdorff_distance(outline) <= 1
        ):
            if record["sources"].get("height_m") != "OSM height":
                put(
                    record,
                    "height_m",
                    number(survey["ceiling"], 2.4, 100),
                    LASER + " (ceiling)",
                )
            put(record, "roof_rise_m", survey["rise"], LASER)
            if survey["name"]:
                put(record, "landmark", survey["name"], LASER)
    if fid in CAMPUS:
        name, expected, style, crop = CAMPUS[fid]
        if max(abs(bounds - expected)) > 1.2e-5 or record.get("name") != name:
            return
        put(record, "landmark", name, "U-M Bentley archive")
        put(record, "style", style, "U-M Bentley archive")
        put(record, "material", "stone", PHOTO)
        put(record, "color", color(np.asarray(atlas.crop(crop)).reshape(-1, 3)), PHOTO)
        if fid == "way/193357102":
            put(record, "height_m", 58.52, "U-M Regents, 192 ft")


def identities(features, city=DATA, ortho=None, *, database=CITY_DB):
    """Return a dict keyed by building ID. Missing values are omitted.
    Pass an existing CityOrtho for additional citywide aerial roof samples.
    Run once in the parent before forking workers. No database is required to play.
    """
    rows = json.loads((CAPTURE / "building-evidence.json").read_text())
    surveys = json.loads(SURVEYS.read_text())
    with Image.open(CAPTURE / "campus-facades.webp") as image:
        atlas = image.convert("RGB")
    result = {}
    buildings = []
    eligible = []
    for f in features:
        if f["kind"] != "building":
            continue
        tags = f["tags"]
        fid = f["id"]
        rec = result[fid] = tagged(tags)
        g = sh.geometry.shape(f["geometry"])
        whole = tags.get("building:part", "no") == "no" and g.area >= 12
        buildings.append((fid, rec, g, whole))
        if whole:
            eligible.append((rec, g))
    if eligible:
        records, shapes = zip(*eligible)
        municipal(records, np.asarray(shapes, dtype=object), database)
    # Suppress historical imagery/surveys when construction may be more recent.
    aerial = ortho is not None and (city / "raw/city-rasters/manifest.json").is_file()
    for fid, rec, g, whole in buildings:
        registered(rec, fid, g, rows, surveys, atlas)
        year = rec.get("year", rec.get("parcel_year", 0))
        if aerial and whole and "roof_color" not in rec and year <= 2024:
            put(
                rec,
                "roof_color",
                roof_sample(g, ortho.grid),
                "USDA NAIP 2024 roof interior",
            )
    return result


def coverage(result):
    return {
        k: dict(Counter(r["sources"][k] for r in result.values() if k in r["sources"]))
        for k in sorted({k for r in result.values() for k in r["sources"]})
    }


if __name__ == "__main__":
    from city_rasters import CityOrtho

    features = json.loads((DATA / "inventory.json").read_text())["features"]
    print(json.dumps(coverage(identities(features, ortho=CityOrtho())), indent=2))
