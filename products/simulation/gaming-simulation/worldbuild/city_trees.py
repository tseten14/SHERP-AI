"""Join baked placements to municipal inventory points before packing the city.

Output is bake input only. Names are observed. Growth form, height, crown
spread, bark and colour are artistic approximations unless measurements exist.
"""

import argparse
from collections import Counter
from hashlib import blake2s
import json
import math
from pathlib import Path
from random import Random
import sqlite3

from geography import DATA, REPO

ARCHIVE = REPO / "apps/web/map-data/ann-arbor-driving-2026-12-07.mbtiles"
# Typical visual range in metres, and a linear leaf tint per growth form.
FORMS = {
    "maple": (6, 16, (0.91, 1.00, 0.76)),
    "oak": (8, 20, (0.74, 0.82, 0.70)),
    "elm": (8, 19, (0.92, 0.94, 0.72)),
    "locust": (6, 15, (1.16, 1.09, 0.62)),
    "linden": (6, 15, (0.85, 0.99, 0.76)),
    "plane": (9, 21, (1.04, 1.03, 0.83)),
    "upright": (5, 15, (1.08, 1.10, 0.73)),
    "flowering": (3.6, 8.5, (0.95, 0.90, 0.62)),
    "spruce": (6, 17, (0.49, 0.72, 0.93)),
    "pine": (8, 20, (0.61, 0.78, 0.75)),
    "willow": (6, 15, (0.92, 1.05, 0.79)),
}
FAMILIES = {
    "maple": "maple boxelder acer",
    "oak": "oak walnut hickory chestnut buckeye beech quercus",
    "elm": "elm zelkova hackberry ulmus",
    "locust": "honeylocust coffeetree ash locust gleditsia",
    "linden": "linden basswood hornbeam hophornbeam tilia",
    "plane": "planetree sycamore cottonwood catalpa platanus",
    "upright": "ginkgo tuliptree poplar sweetgum redwood pear katsura",
    "flowering": "apple crabapple lilac serviceberry redbud cherry dogwood plum hawthorn magnolia malus",
    "spruce": "spruce cedar fir redcedar hemlock cypress baldcypress picea",
    "pine": "pine pinus",
    "willow": "willow salix",
}
GENERA = {genus: form for form, names in FAMILIES.items() for genus in names.split()}


def number(value):
    try:
        n = float(value)
    except (TypeError, ValueError):
        return 0
    return n if math.isfinite(n) and n > 0 else 0


def labels(path):
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        for identity, raw in db.execute(
            "SELECT id,feature FROM objects WHERE id LIKE 'ann_arbor_trees/%'"
        ):
            p = json.loads(raw)["properties"]
            yield identity, {**json.loads(p.get("tags") or "{}"), **p}


def inventory(root, archive):
    records = dict(labels(archive))
    points = {}
    data = json.loads((root / "inventory.json").read_text())
    for f in data["features"]:
        if f["kind"] != "tree" and f["tags"].get("natural") != "tree":
            continue
        if f["geometry"]["type"] != "Point":
            continue
        x, y = f["geometry"]["coordinates"][:2]
        fid = f["id"]
        key = (round(x, 3), round(y, 3))
        if key not in points or fid in records:
            points[key] = (fid, {**f["tags"], **records.get(fid, {})})
    return points


def placement(point, east, north, records, counts):
    x, y, z = point[:3]
    xy = (round(east + x, 3), round(north - z, 3))
    fid, tags = records.get(xy, (f"wood/{xy}", {}))
    name = (tags.get("name") or tags.get("species") or "").lower().strip()
    if name.startswith(("vacant", "unplantable", "stump", "removed", "dead tree")):
        counts["non_tree_sites_excluded"] += 1
        return None
    rng = Random(int.from_bytes(blake2s(fid.encode(), digest_size=8).digest(), "big"))
    genus = name.replace("honey locust", "honeylocust").replace(" ", ",").split(",")[0]
    form = GENERA.get(genus)
    if form is None:
        form = rng.choice(("maple", "oak", "elm", "linden", "pine", "plane"))
        counts["inferred_form"] += 1
    else:
        counts["named_form"] += 1
    if fid.startswith("ann_arbor_trees/"):
        counts["municipal"] += 1
    elif fid.startswith("wood/"):
        counts["woodland_fill"] += 1
    else:
        counts["other_mapped"] += 1
    low, high, tint = FORMS[form]
    # Municipal diameter and height_ft are in inches and feet. OSM height is m.
    dbh = number(tags.get("dbh") or tags.get("diameter"))
    height = number(tags.get("height_ft")) * 0.3048 or number(tags.get("height"))
    maturity = rng.betavariate(2.8, 2.25)
    if 0 < dbh < 150 and fid.startswith("ann_arbor_trees/"):
        counts["measured_dbh"] += 1
        maturity = min(1.0, (dbh / 30) ** 0.65)
    if 1.5 <= height <= 40:
        counts["measured_height"] += 1
    else:
        height = low + maturity * (high - low)
    if "silver" in name:
        tint = (0.86, 0.97, 1.04)
    elif "blue" in name and form == "spruce":
        tint = (0.62, 0.84, 1.24)
    elif "red" in name and form == "maple":
        tint = (1.04, 0.88, 0.64)
    elif "purple" in name or "crimson" in name:
        tint = (1.35, 0.52, 0.83)
    brightness = rng.uniform(0.84, 1.12)
    spread = rng.uniform(0.83, 1.09) * (0.85 + maturity * 0.26)
    shade = [brightness * t * rng.uniform(0.92, 1.08) for t in tint]
    counts[form] += 1
    values = [
        rng.uniform(0, math.tau),
        height,
        spread,
        spread * rng.uniform(0.78, 1.17),
        *shade,
    ]
    return [round(x, 4), round(y, 4), round(z, 4), form, *[round(v, 4) for v in values]]


def prepare(pilot, root=DATA, archive=ARCHIVE):
    build = root / "city-build"
    records = inventory(root, archive)
    downtown = json.loads((pilot / "trees.json").read_text())
    counts = Counter()
    output = {}
    for key, east, north, interior in json.loads((build / "cells.json").read_text()):
        if interior:
            points = downtown.get(key, [])
        else:
            points = json.loads((build / f"{key}.json").read_text())["trees"]
        result = []
        for point in points:
            item = placement(point, east, north, records, counts)
            if item:
                result.append(item)
        if result:
            output[key] = result
    if not counts["named_form"] or not counts["municipal"]:
        raise ValueError("No mapped city trees matched the placement data")
    (build / "city-trees.json").write_text(json.dumps(output, separators=(",", ":")))
    counts["trees"] = sum(map(len, output.values()))
    counts["cells"] = len(output)
    (build / "tree-report.json").write_text(json.dumps(counts, indent=2))
    print(json.dumps(counts, sort_keys=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot", type=Path, required=True)
    prepare(parser.parse_args().pilot)
