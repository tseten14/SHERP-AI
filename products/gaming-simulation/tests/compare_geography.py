"""Read-only comparison of two local Ann Arbor bakes. Emits aggregate JSON only."""

import argparse
from collections import Counter
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile

import numpy as np
import shapely as geo
from shapely.geometry import shape
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worldbuild"))
from aerial import Orthophoto  # noqa: E402
from build import BASE, building_height  # noqa: E402
from geography import REPO, Terrain, digest  # noqa: E402
from lanes import restrictions_at_node  # noqa: E402


def check(condition, label):
    if not condition:
        raise ValueError(label)


def read(root, filename):
    return json.loads((root / filename).read_text())


SURFACES = set(
    "ground asphalt path apron crosswalk tree_well parking paint lane_dash water lawn".split()
)
ARCHITECTURE = set("roof 0 1 2 3 4 red cream storefront office elevation slate".split())


def city_mesh(path):
    """Decode the de-indexed city mesh, including the new two-float UV2 channels."""
    data = memoryview(path.read_bytes())
    offset = 0
    surfaces = {}
    roofs = []
    seen = set()
    while offset < len(data):
        length = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        label = bytes(data[offset : offset + length]).decode("ascii")
        check(
            label in SURFACES | ARCHITECTURE and label not in seen,
            f"{path.name} invalid batch",
        )
        seen.add(label)
        offset += length
        count = struct.unpack_from("<I", data, offset)[0]
        offset += 4
        # Positions, normals and UVs are separate contiguous arrays, then optional UV2.
        stride = 10 if label in {"elevation", "slate"} else 8
        end = offset + 4 * stride * count
        check(
            count > 0 and count % 3 == 0 and end <= len(data),
            f"{path.name} {label} length",
        )
        batch = data[offset:end]
        values = np.frombuffer(batch, "<f4")
        check(np.isfinite(values).all(), f"{path.name} {label} non-finite")
        if label in SURFACES:
            surfaces[label] = batch
        if label in {"roof", "slate"}:
            roofs.append(values[: 3 * count].reshape(-1, 3, 3))
        offset = end
    check("ground" in surfaces, f"{path.name} missing terrain")
    return surfaces, roofs


def roof_area(parts):
    if not parts:
        return 0.0
    a, b, c = np.concatenate(parts).astype(float).transpose(1, 0, 2)
    return float(abs(np.cross(b - a, c - a)[:, 1]).sum() * 0.5)


def full_gameplay(roots, cells):
    worlds = [read(r, "world.json") for r in roots]
    catalogs = [read(r, "free-roam.json") for r in roots]
    baseline, staged = catalogs
    check(baseline["sha256"] == staged["sha256"], "gameplay manifest")
    keys = set(baseline["navigation"])
    check(
        keys
        and keys <= cells.keys()
        and len(keys) == len(baseline["navigation"])
        and baseline["navigation"] == staged["navigation"],
        "navigation tile coverage",
    )
    check(
        {f"{key}.res" for key in keys}
        == {name for name in staged["sha256"] if name.endswith(".res")},
        "navigation resources",
    )
    for r, w, game in zip(roots, worlds, catalogs, strict=True):
        check(
            w["chunks"].keys() == cells.keys()
            and w["crs"] == "EPSG:32617"
            and w["cell"] == 160
            and w["origin"] == worlds[0]["origin"],
            "world coordinate system",
        )
        check(w["chunks"] == worlds[0]["chunks"], "chunk mounts")
        for k, chunk in w["chunks"].items():
            check(chunk["origin"] == cells[k][:2], f"cell origin {k}")
        pack = w["cityPack"]
        check(
            re.fullmatch(r"city-[0-9a-f]{64}\.pck", pack)
            and pack == game["cityPack"]
            and digest(r / "native" / pack) == pack[5:-4],
            "city pack integrity",
        )
        check(
            re.fullmatch(r"roam-[a-zA-Z0-9_-]+", game["directory"]),
            "gameplay directory",
        )
        folder = r / game["directory"]
        for name, sha in game["sha256"].items():
            check(name == Path(name).name and digest(folder / name) == sha, name)
    check("roads.json" in staged["sha256"], "missing gameplay lanes")
    roads = read(roots[1] / staged["directory"], "roads.json")
    lanes = read(roots[1], "lanes.json")["lanes"]
    network = read(roots[1], "network-full.json")
    check(0 <= roads["spawn"] < len(lanes), "spawn lane")
    for lane, game in zip(lanes, roads["lanes"], strict=True):
        edge = network["edges"][lane["edge"]]
        check(
            edge["mode"] == "motor"
            and edge["source"] == lane["source"]
            and game["edge"] == lane["edge"]
            and game["ordinal"] == lane["ordinal"]
            and game["next"] == lane["successors"]
            and game["end"] == lane["exit"],
            "lane topology",
        )
        check(
            [[game[p][0], -game[p][2]] for p in ("a", "b")] == lane["line"],
            "lane endpoints",
        )
    return dict(
        lanes=len(lanes),
        nodes=len(network["nodes"]),
        edges=len(network["edges"]),
        navigation_tiles=len(keys),
        gameplay_files=len(staged["sha256"]),
    )


def pilot_scenes(roots, cells, engine):
    """Use isolated native readers for the downtown scenes absent from the raw bake."""
    expected = {
        k + suffix
        for k, (_, _, pilot) in cells.items()
        if pilot
        for suffix in (".scn", "-far.scn")
    }
    tests = Path(__file__).resolve().parent
    fingerprints = []
    for root in roots:
        with tempfile.TemporaryDirectory() as tmp:
            run = subprocess.run(
                [
                    engine,
                    "--headless",
                    "--log-file",
                    Path(tmp) / "reader.log",
                    "--path",
                    tests.parent / "native",
                    "--script",
                    tests / "compare_pilot.gd",
                    "--",
                    root.resolve(),
                ],
                check=True,
                text=True,
                stdout=subprocess.PIPE,
                timeout=120,
            )
        lines = [
            line
            for line in run.stdout.splitlines()
            if line.startswith("PILOT_GEOMETRY ")
        ]
        check(len(lines) == 1, "missing native pilot geometry report")
        report = json.loads(lines[0].split(" ", 1)[1])
        check(report.keys() == expected and expected, "mounted pilot coverage")
        fingerprints.append(report)
    triangles = Counter()
    colliders = 0
    for name, a in fingerprints[0].items():
        check(
            a == fingerprints[1][name],
            f"changed packed pilot terrain or collisions at {name}",
        )
        triangles.update(a["triangles"])
        colliders += a["colliders"]
    return dict(
        scenes=len(expected), unchanged_triangles=triangles, colliders=colliders
    )


def compare_full_city(baseline, staged, engine=None):
    """Compare independent full-city bakes. The downtown pilot has no raw .bin files."""
    roots = baseline, staged
    check(baseline.resolve() != staged.resolve(), "supply two different directories")
    names = (
        "inventory.json network.json network-full.json lanes.json route.json furniture.json "
        "landmarks.json views.json raw/boundary.geojson "
        "raw/city-rasters/manifest.json city-build/cells.json"
    )
    for name in names.split():
        check(digest(baseline / name) == digest(staged / name), name)
    # New authoring cameras may follow the reference views. Existing
    # positions and angles remain exact and keep their original indices.
    old_views = read(baseline, "street-review.json")
    new_views = read(staged, "street-review.json")
    check(
        len(old_views) >= 5 and old_views == new_views[: len(old_views)],
        "street-review.json",
    )
    rasters = read(staged, "raw/city-rasters/manifest.json")["tiles"]
    check(len(rasters) == 32, "expected DEM and NAIP tile sets")
    for tile in rasters:
        name = tile["name"]
        check(
            Path(name).name == name
            and all(
                digest(r / "raw/city-rasters" / name) == tile["sha256"] for r in roots
            ),
            name,
        )
    builds = [r / "city-build" for r in roots]
    entries = read(builds[1], "cells.json")
    cells = {k: [x, y, pilot] for k, x, y, pilot in entries}
    check(len(cells) == len(entries) and cells, "invalid city cell table")
    raw = {k for k, (_, _, pilot) in cells.items() if not pilot}
    faces = {f.stem for f in builds[0].glob("*.faces")}
    check(raw and faces and faces <= raw, "missing raw cells or navigation inputs")
    for folder in builds:
        check(raw == {f.stem for f in folder.glob("*.bin")}, "raw cell coverage")
        check(
            faces == {f.stem for f in folder.glob("*.faces")}, "Recast input coverage"
        )
    triangles = Counter()
    roof_delta = 0.0
    for k in sorted(raw):
        a, b = [read(folder, k + ".json") for folder in builds]
        for field in ("trees", "props", "road", "buildings"):
            check(a[field] == b[field], f"{k} {field}")
        files = [".jpg"]
        if a["road"]:
            files.append(".png")
        if k in faces:
            files.append(".faces")
        for suffix in files:
            left, right = [folder / (k + suffix) for folder in builds]
            check(left.stat().st_size and digest(left) == digest(right), k + suffix)
            if suffix == ".faces":
                check(left.stat().st_size % 36 == 0, f"{k} invalid Recast triangles")
        (old, old_roofs), (new, new_roofs) = [
            city_mesh(folder / (k + ".bin")) for folder in builds
        ]
        check(old.keys() == new.keys(), f"{k} surface coverage")
        for label, batch in old.items():
            check(batch == new[label], f"{k} changed {label}")
            triangles[label] += len(batch) // 96

        # Ridges and wall heights can change. Their projected cover must remain stable.
        delta = abs(roof_area(old_roofs) - roof_area(new_roofs))
        check(delta < 0.15, f"{k} roof coverage changed by {delta} square metres")
        roof_delta = max(roof_delta, delta)
    gameplay = full_gameplay(roots, cells)
    return dict(
        cells=len(cells),
        raw_cells=len(raw),
        pilot_cells=len(cells) - len(raw),
        pilot_scenes=pilot_scenes(roots, cells, engine) if engine else None,
        terrain_and_imagery_tiles=len(rasters),
        unchanged_triangles=triangles,
        navigation_inputs=len(faces),
        max_cell_roof_area_delta_m2=round(roof_delta, 5),
        **gameplay,
    )


def projected(triangles, x, y):
    return geo.polygons(triangles[:, :, [0, 2]] * [1, -1] + [x, y])


def roads(roots, terrain, chunks):
    network = read(roots[1], "network.json")
    edges = network["edges"]
    lanes = read(roots[1], "lanes.json")["lanes"]
    rules, skipped = restrictions_at_node(network["restrictions"])
    games = [read(r, "free-roam.json") for r in roots]
    directories = [r / game["directory"] for r, game in zip(roots, games)]
    first, second = [read(d, "roads.json") for d in directories]
    check(first == second, "runtime roads including spawn")
    for lane, runtime in zip(lanes, second["lanes"], strict=True):
        edge = edges[lane["edge"]]
        check(
            edge["mode"] == "motor" and lane["source"] == edge["source"], "lane source"
        )
        check(runtime["next"] == lane["successors"], "lane successors")
        for i in runtime["next"]:
            dest = lanes[i]
            check(lane["exit"] == dest["entry"], "disconnected lane")
            for rule, way in rules[lane["exit"], lane["source"]]:
                check(
                    (dest["source"] == way) == rule.startswith("only_"),
                    "turn restriction",
                )
    east, north = np.array([lane["line"] for lane in lanes]).reshape(-1, 2).T
    xyz = np.array([[lane["a"], lane["b"]] for lane in second["lanes"]]).reshape(-1, 3)
    expected = np.column_stack([east, terrain(east, north) - BASE + 0.17, -north])
    np.testing.assert_allclose(xyz, expected, rtol=0, atol=0.00051)

    # Pedestrian inputs intentionally lose space to props. Include the two-metre Recast pads.
    keys = games[0]["navigation"]
    check(keys == games[1]["navigation"], "pedestrian tile coverage")
    losses = []
    for key in keys:
        x, y = chunks[key]["origin"]
        areas = []
        for d in directories:
            check((d / (key + ".res")).stat().st_size, "missing navigation mesh")
            tri = (
                np.fromfile(d / (key + ".faces"), "<f4").astype(float).reshape(-1, 3, 3)
            )
            u, h, v = tri.reshape(-1, 3).T
            np.testing.assert_allclose(
                h, terrain(x + u, y - v) - BASE + 0.2, rtol=0, atol=0.0001
            )
            areas.append(float(geo.area(projected(tri, 0, 0)).sum()))
        check(0 < areas[1] <= areas[0] + 0.001, "pedestrian tile extent")
        losses.append(areas[0] - areas[1])
    return dict(
        nodes=len(network["nodes"]),
        edges=len(edges),
        lanes=len(lanes),
        skipped_restrictions=len(skipped),
        bridge_edges=sum(bool(e["bridge"]) for e in edges),
        bridge_lanes=sum(bool(edges[lane["edge"]]["bridge"]) for lane in lanes),
        pedestrian_tiles=len(keys),
        reduced_tiles=sum(v > 0.001 for v in losses),
        padded_walk_area_removed_m2=round(sum(losses), 3),
    )


def compare_meshes(roots, file, details=False):
    # Compare actual near-mesh inputs to pack.gd, including transforms. Decals have no collision.
    a, b = [trimesh.load_scene(r / file, process=False) for r in roots]
    names = (a.geometry.keys() | b.geometry.keys()) - {
        "paint",
        "crosswalk",
        "lane_dash",
        "approach",
    }
    if details:
        names = {"curb"} if "curb" in names else set()
    for name in names:
        left, right = a.geometry[name], b.geometry[name]
        check(
            np.array_equal(left.vertices, right.vertices)
            and np.array_equal(left.faces, right.faces),
            f"{file} {name}",
        )
        for scene in (a, b):
            transform, mesh = scene.graph[name]
            check(
                mesh == name and np.array_equal(transform, np.eye(4)), "GLB transform"
            )
    return b.geometry


def compare(baseline, staged):
    roots = baseline, staged
    check(baseline.resolve() != staged.resolve(), "supply two different directories")
    for name in (
        "raw/osm.xml inventory.json network.json lanes.json terrain/grid.json "
        "terrain/elevation.f32 terrain/terrain3d.f32 shop-edges.json shop-signs.json "
        "trees.json furniture.json views.json landmarks.json route.json street-review.json"
    ).split():
        check(digest(baseline / name) == digest(staged / name), name)
    inv = read(staged, "inventory.json")
    check(digest(staged / "raw/osm.xml") == inv["sha256"], "inventory source")
    worlds = [read(r, "world.json") for r in roots]
    world = worlds[1]
    chunks, size = world["chunks"], world["cell"]
    for r, w in zip(roots, worlds):
        check(
            w["chunks"].keys() == chunks.keys() and w["cell"] == size, "chunk coverage"
        )
        check(
            w["crs"] == inv["crs"]
            and np.allclose(w["origin"], inv["origin"], rtol=0, atol=1e-6),
            "projected origin",
        )
        check(
            w["cityPack"] == read(r, "free-roam.json")["cityPack"],
            "mismatched city pack",
        )
    terrain, aerial = Terrain(), Orthophoto()
    grid = read(staged, "terrain/grid.json")
    y, x = np.indices((grid["height"], grid["width"])) * grid["spacing"]
    heights = terrain(grid["x"] + x, grid["north"] - y) - grid["base"]
    for name in ("elevation", "terrain3d"):
        data = np.fromfile(staged / f"terrain/{name}.f32", "<f4")
        np.testing.assert_allclose(data, heights.ravel(), rtol=0, atol=0.0001)

    evidence = read(REPO, "apps/web/public/realworld/capture/building-evidence.json")
    buildings, bridges, sources = {}, [], Counter()
    roof_levels, matched = {}, set()
    features = {f["id"]: f for f in inv["features"]}
    check(len(features) == len(inv["features"]), "duplicate feature ID")
    for key, f in features.items():
        if f["kind"] == "building":
            buildings[key] = shape(f["geometry"])
            p = buildings[key].representative_point()
            height = building_height(f, buildings[key], evidence)
            if f["tags"].get("name") == "Burton Memorial Tower":
                height = 192 * 0.3048
            roof_levels[key] = terrain(p.x, p.y) - BASE + height
            sources[f["height_source"]] += 1
        if f["kind"] == "road" and f["tags"].get("bridge") == "yes":
            bridges.append(
                (shape(f["geometry"]), max(1, int(f["tags"].get("layer", 1))))
            )
    views = read(staged, "views.json")
    for v in views:
        x, _, z = v["position"]
        check(
            shape(features[v["source"]]["geometry"]).distance(geo.Point(x, -z)) < 0.001,
            "view alignment",
        )
    decks = {layer: [] for _, layer in bridges}
    curbs, roof_error = 0, 0
    for key, chunk in chunks.items():
        for r, w in zip(roots, worlds):
            c = w["chunks"][key]
            check(
                all(
                    c[n] == chunk[n]
                    for n in ("origin", "entities", "file", "navigation")
                ),
                "chunk placement",
            )
            check(digest(r / "chunks" / c["file"]) == c["sha256"], "source GLB digest")
        if chunk["navigation"]:
            check(
                digest(baseline / chunk["navigation"])
                == digest(staged / chunk["navigation"]),
                "navigation graph",
            )
        detail = Path("road-detail") / chunk["file"]
        if any((r / detail).exists() for r in roots):
            curbs += int("curb" in compare_meshes(roots, detail, True))
        meshes = compare_meshes(roots, Path("optimized") / chunk["file"])
        x, y = chunk["origin"]
        tile = geo.box(x, y, x + size, y + size)
        ids = buildings.keys() & set(chunk["entities"])
        expected = geo.union_all([buildings[i] for i in ids]).intersection(tile)
        roofs = projected(meshes["roof"].triangles, x, y) if "roof" in meshes else []
        if len(roofs):
            # Require one roof sample per source footprint. Pitched ridges add up to 3.5 m.
            u, h, v = meshes["roof"].triangles_center.T
            points = geo.points(x + u, y - v)
            for i in ids - matched:
                delta = h[geo.covers(buildings[i], points)] - roof_levels[i]
                if np.any((delta >= -0.001) & (delta <= 3.501)):
                    matched.add(i)
        observed = geo.union_all(roofs, grid_size=0.0001)
        error = geo.symmetric_difference(expected, observed, grid_size=0.0001).area
        roof_error = max(roof_error, error)
        check(error < 0.15, "projected roof footprint")
        # Check registration against the same local NAIP exports, not independent ground truth.
        image = np.asarray(aerial.tile(x, y, size))
        for name in ("ground", "roof"):
            if name in meshes:
                mesh = meshes[name]
                np.testing.assert_array_equal(
                    mesh.visual.material.baseColorTexture, image
                )
                np.testing.assert_allclose(
                    mesh.visual.uv * size,
                    mesh.vertices[:, [0, 2]] * [1, -1],
                    atol=0.0001,
                    rtol=0,
                )
        for name, offset in (("ground", 0), ("asphalt", 0.17), ("path", 0.29)):
            if name not in meshes:
                continue
            u, h, v = meshes[name].vertices.T
            delta = h + BASE - terrain(x + u, y - v)
            if name == "path":
                # Each deck triangle must use the expected layer offset at all three vertices.
                path = meshes[name]
                remaining = delta[path.faces]
                for layer in decks:
                    mask = (abs(remaining - 4.2 * layer) < 0.0001).all(axis=1)
                    decks[layer].extend(projected(path.triangles[mask], x, y))
                    remaining[mask] = offset
                delta = remaining
            np.testing.assert_allclose(delta, offset, atol=0.0001, rtol=0)
    check(matched == buildings.keys(), "missing roof at expected building height")
    footprints = {
        layer: geo.union_all(tris, grid_size=0.0001).buffer(0.001)
        for layer, tris in decks.items()
    }
    for line, layer in bridges:
        check(footprints[layer].covers(line), "bridge centreline outside elevated deck")
    return dict(
        features=Counter(f["kind"] for f in features.values()),
        height_sources=sources,
        height_samples=len(matched),
        chunks=len(chunks),
        curb_cells=curbs,
        aligned_views=len(views),
        bridge_ways=len(bridges),
        terrain_samples=int(heights.size),
        max_cell_roof_symmetric_difference_m2=round(roof_error, 5),
        **roads(roots, terrain, chunks),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("staged", type=Path)
    parser.add_argument(
        "--full-city",
        action="store_true",
        help="Compare city-build tiles and the complete gameplay catalogs",
    )
    parser.add_argument(
        "--godot",
        type=Path,
        help="Also compare mounted near/far downtown meshes and collision shapes with this headless Godot executable",
    )
    args = parser.parse_args()
    if args.godot and not args.full_city:
        parser.error("--godot requires --full-city")
    result = (
        compare_full_city(args.baseline, args.staged, args.godot)
        if args.full_city
        else compare(args.baseline, args.staged)
    )
    print(json.dumps(result, indent=2))
