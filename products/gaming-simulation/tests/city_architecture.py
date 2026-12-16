"""Fast offline checks for evidence precedence and wall continuity at cell cuts."""

import sys
from pathlib import Path

import numpy as np
import shapely as sh

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worldbuild"))
import city_mesh as mesh  # noqa: E402
from city_styles import CORNERS, SIDING, design  # noqa: E402
from city_identity import tagged  # noqa: E402


def test_styles():
    g = sh.box(146, 6, 168, 16)
    f = {
        "building": "house",
        "building:colour": "#864322",
        "building:levels": "2",
        "height": "22 ft",
        "roof:shape": "flat",
    }
    data = tagged(f)
    r = design("way/example", data, g)
    assert r["style"] == SIDING and r["floors"] == 2 and r["rgb"] == 0x864322
    assert abs(r["height"] - 6.71) < 0.001 and not r["pitched"]
    for name, (style, rgb) in CORNERS.items():
        item = design(name, {}, g)
        assert (item["style"], item["rgb"]) == (style, int(rgb, 16))
    assert len(set(CORNERS.values())) == 8
    assert design("way/example", data, g) == r
    assert "height_m" not in tagged({"height": "NaN"})


def test_edges():
    mesh.terrain = lambda x, y: np.full(np.broadcast(x, y).shape, 240.0)
    mesh.streets = sh.STRtree([sh.LineString([(110.0, 0.0), (225.0, 0.0)])])
    footprint = sh.box(145, 9, 173, 22)
    for kind in ["house", "retail", "garage"]:
        fid = "way/" + kind
        mesh.designs = {
            fid: design(fid, dict(kind=kind, levels=2, height_m=8.3), footprint)
        }
        edges = []
        for base in [0, 160]:
            cell = mesh.Cell(base, 0)
            cell.building(footprint, {"id": fid})
            cut = set()
            for pts, uv, attr in cell.batches["elevation"]:
                assert np.all(np.isfinite(pts)) and np.all(np.isfinite(uv))
                assert np.all(attr[:, 0] == mesh.designs[fid]["rgb"])
                triangles = pts.reshape(-1, 3, 3)
                assert not np.any((triangles[:, :, 0] == 160 - base).all(axis=1))
                for p, t, r in zip(pts, uv, attr):
                    if p[0] == 160 - base and p[1] >= 0:
                        cut.add(tuple(np.round([*p[1:], *t, *r], 5)))
            assert cut
            edges.append(cut)
        assert edges[0] == edges[1], (kind, edges)


if __name__ == "__main__":
    test_styles()
    test_edges()
    print("CITY_ARCHITECTURE colors, storeys, heights and seam checks passed")
