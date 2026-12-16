"""Check projected city coverage, packed cell placement and the live lane network."""

from pathlib import Path
import json
import sys

import numpy as np
import shapely as sh

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worldbuild"))
from city_extent import local_boundary  # noqa: E402
from geography import DATA, ORIGIN, digest  # noqa: E402


def read(name):
    return json.loads((DATA / name).read_text())


def main():
    world = read("world.json")
    assert world["crs"] == "EPSG:32617" and world["cell"] == 160
    assert np.allclose(world["origin"], ORIGIN, rtol=0, atol=1e-6)
    cells = world["chunks"]
    place = local_boundary()
    bounds = []
    for key, v in cells.items():
        ix, iy = map(int, key.split("_"))
        x, y = v["origin"]
        assert (x, y) == (160 * ix, 160 * iy)
        assert v["near"] == "res://sherpai_ann_arbor/" + key + ".scn"
        assert v["far"] == "res://sherpai_ann_arbor/" + key + "-far.scn"
        bounds.append(sh.box(x, y, x + 160, y + 160))
    cover = sh.coverage_union_all(bounds)
    missing = place.difference(cover)
    assert missing.is_empty, missing.area
    pack = DATA / "native" / world["cityPack"]
    assert pack.name == "city-" + digest(pack) + ".pck"
    roam = read("free-roam.json")
    assert roam["cityPack"] == world["cityPack"]
    assert set(roam["navigation"]) <= cells.keys()
    folder = DATA / roam["directory"]
    for name, sha in roam["sha256"].items():
        assert digest(folder / name) == sha, name
    lanes = read(folder / "roads.json")["lanes"]
    edges = np.asarray([[lane["a"], lane["b"]] for lane in lanes])
    assert np.isfinite(edges).all()
    segments = sh.linestrings(edges[:, :, [0, 2]] * [1, -1])
    sh.prepare(cover)
    assert np.all(sh.covers(cover, segments)), "Lanes exit the prepared map"
    inside = sh.intersects(place, segments)
    network = read("network-full.json")
    ids = {lane["edge"] for lane in lanes}
    streets = [network["edges"][i] for i in ids]
    length = sum(
        sh.LineString([network["nodes"][e["a"]], network["nodes"][e["b"]]]).length
        for e in streets
    )
    print(
        json.dumps(
            dict(
                area_km2=round(place.area / 1e6, 6),
                missing_m2=missing.area,
                packed_km2=round(cover.area / 1e6, 4),
                cells=len(cells),
                pack_bytes=pack.stat().st_size,
                navigation=len(roam["navigation"]),
                roads_km_including_buffer=round(length / 1000, 2),
                directed_lanes=len(lanes),
                lanes_touching_city=int(inside.sum()),
            )
        )
    )


if __name__ == "__main__":
    main()
