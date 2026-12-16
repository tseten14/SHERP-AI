"""Validate the baked placement metadata using the same local map snapshot."""

from collections import Counter
from pathlib import Path
import json
import math
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worldbuild"))
from city_trees import ARCHIVE, FORMS, inventory, placement  # noqa: E402
from geography import DATA  # noqa: E402


def test_metadata():
    def sample(name, **measurements):
        tags = {"name": name, **measurements}
        records = {(21, -16): ("ann_arbor_trees/144", tags)}
        return placement([21, 3.2, 16], 0, 0, records, Counter())

    for site in ["Unplantable Site", "stump", "Vacant Site, Small"]:
        assert sample(site) is None
    assert sample("Spruce, Blue")[3] == "spruce"
    assert sample("Honeylocust, Thornless")[3] == "locust"
    young = sample("Maple, Red", dbh="3")
    mature = sample("Maple, Red", diameter="24")
    assert young[5] < mature[5]
    assert sample("Maple, Red", diameter="24") == mature
    assert sample("Oak, Swamp White", height_ft="40")[5] == 12.192
    assert sample("Pine", height="nan", dbh="0")[5] > 0


def validate_staged():
    build = DATA / "city-build"
    report = json.loads((build / "tree-report.json").read_text())
    sites = inventory(DATA, ARCHIVE)
    batches = json.loads((build / "city-trees.json").read_text())
    forms = Counter()
    municipal = 0
    downtown = 0
    exterior = 0
    for key, east, north, pilot in json.loads((build / "cells.json").read_text()):
        for row in batches.get(key, []):
            x, y, z, form, angle, height, sx, sz, r, g, b = row
            assert -0.001 <= x <= 160.001 and -160.001 <= z <= 0.001
            assert math.isfinite(y) and 0 <= angle <= 6.284
            assert 1.5 <= height <= 40 and min(sx, sz, r, g, b) > 0
            forms[form] += 1
            key_xy = (round(east + x, 3), round(north - z, 3))
            fid, tags = sites.get(key_xy, ("", {}))
            if not fid:
                # Local XYZ are quantized to 0.1 mm after the 1 mm index join.
                # At a half millimetre, both adjacent keys are valid.
                options = [
                    (round(east + x + dx, 3), round(north - z + dy, 3))
                    for dx in (-0.00005, 0.00005)
                    for dy in (-0.00005, 0.00005)
                ]
                fid, tags = next((sites[k] for k in options if k in sites), ("", {}))
            if not fid.startswith("ann_arbor_trees/"):
                continue
            municipal += 1
            downtown += int(pilot)
            exterior += int(not pilot)
            name = (tags.get("name") or "").lower().strip()
            assert not name.startswith(("vacant", "unplantable", "stump"))
            for genus in ("maple", "oak", "elm", "spruce", "pine"):
                if name.split(",")[0] == genus:
                    assert form == genus, (fid, name, form)
    assert set(forms) == set(FORMS)
    assert all(report[form] == n for form, n in forms.items())
    assert report["cells"] == len(batches)
    assert report["trees"] == sum(forms.values())
    assert report["non_tree_sites_excluded"] > 0
    assert report["named_form"] + report["inferred_form"] == report["trees"]
    assert report["municipal"] == municipal and downtown and exterior, (
        report["municipal"],
        municipal,
        downtown,
        exterior,
    )
    print("CITY_TREE_INVENTORY", dict(downtown=downtown, exterior=exterior), report)


if __name__ == "__main__":
    test_metadata()
    validate_staged()
