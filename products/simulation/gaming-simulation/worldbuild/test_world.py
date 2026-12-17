"""Run against the staged city to validate the actual inputs and optimized outputs."""

import json
import math
import struct
import unittest
from collections import defaultdict
import networkx as nx
import numpy as np
from PIL import Image
from shapely.geometry import shape, Point
from geography import DATA, CLIP, Terrain, INVERSE, ORIGIN, xy, digest
from aerial import Orthophoto


def read(name):
    return json.loads((DATA / name).read_text())


def gltf(path):
    with path.open("rb") as f:
        magic, version, size = struct.unpack("<4sII", f.read(12))
        if (magic, version, size) != (b"glTF", 2, path.stat().st_size):
            raise ValueError(path)
        length, kind = struct.unpack("<I4s", f.read(8))
        if kind != b"JSON":
            raise ValueError(path)
        return json.loads(f.read(length))


class WorldTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = read("world.json")
        cls.inventory = read("inventory.json")
        cls.records = {f["id"]: f for f in cls.inventory["features"]}

    def test_metric_round_trip_and_source_integrity(self):
        self.assertEqual(digest(DATA / "raw/osm.xml"), self.inventory["sha256"])
        self.assertEqual(len(self.records), len(self.inventory["features"]))
        for lon, lat in [(-83.74, 42.28), (-83.749, 42.275)]:
            x, y = xy(lon, lat)
            np.testing.assert_allclose(
                INVERSE.transform(x + ORIGIN[0], y + ORIGIN[1]),
                (lon, lat),
                atol=1e-9,
                rtol=0,
            )
        for f in self.records.values():
            geo = shape(f["geometry"])
            self.assertTrue(geo.is_valid and not geo.is_empty, f["id"])
            self.assertTrue(CLIP.buffer(0.001).covers(geo), f["id"])

    def test_camera_centrelines_and_directed_connectivity(self):
        net = read("network.json")
        graph = nx.Graph()
        members = defaultdict(set)
        for edge in net["edges"]:
            a, b = edge["a"], edge["b"]
            length = math.dist(net["nodes"][a], net["nodes"][b])
            self.assertAlmostEqual(length, edge["length_m"], delta=0.001)
            if edge["mode"] == "motor":
                graph.add_edge(a, b)
                members[edge["source"]].update((a, b))
        core = max(nx.connected_components(graph), key=len)
        for v in read("views.json"):
            x, _, z = v["position"]
            line = shape(self.records[v["source"]]["geometry"])
            self.assertLess(line.distance(Point(x, -z)), 0.001)
            self.assertTrue(core.intersection(members[v["source"]]))
        self.assertTrue(any(e["crossing"] for e in net["edges"]))
        self.assertTrue(any(e["forward"] != e["reverse"] for e in net["edges"]))

    def test_terrain3d_height_and_aerial_repeatability(self):
        d = read("terrain/grid.json")
        grid = np.fromfile(DATA / "terrain/terrain3d.f32", dtype="<f4").reshape(
            512, 512
        )
        terrain = Terrain()
        for idx, z in [(1, 22), (287, 240), (377, 347)]:
            h = (
                terrain(d["x"] + idx * d["spacing"], d["north"] - z * d["spacing"])
                - d["base"]
            )
            self.assertAlmostEqual(grid[z, idx], h, places=4)
        aerial = Orthophoto()
        a = np.array(aerial.tile(0, 0, 160))
        self.assertGreater(a.std(), 12)
        np.testing.assert_array_equal(a, np.array(aerial.tile(0, 0, 160)))

    def test_lane_connections_have_shared_nodes_and_respect_restrictions(self):
        from lanes import restrictions_at_node

        lanes = read("lanes.json")["lanes"]
        rules, _ = restrictions_at_node(self.inventory["restrictions"])
        for lane in lanes:
            self.assertGreater(math.dist(*lane["line"]), 0.001)
            for i in lane["successors"]:
                dest = lanes[i]
                self.assertEqual(lane["exit"], dest["entry"])
                for rule, way in rules[lane["exit"], lane["source"]]:
                    self.assertEqual(dest["source"] == way, rule.startswith("only_"))

    def test_roofs_match_source_footprints_and_terrain_seams(self):
        import trimesh
        from shapely.geometry import box

        boundaries = {}
        cell = self.world["cell"]
        for k, chunk in self.world["chunks"].items():
            x, y = chunk["origin"]
            scene = trimesh.load_scene(DATA / "chunks" / chunk["file"], process=False)
            ground = scene.geometry["ground"].vertices
            tile = box(x, y, x + cell, y + cell)
            expected = sum(
                shape(self.records[i]["geometry"]).intersection(tile).area
                for i in chunk["entities"]
                if self.records[i]["kind"] == "building"
            )
            actual = 0
            if "roof" in scene.geometry:
                tri = scene.geometry["roof"].triangles
                actual = (
                    np.abs(
                        np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])[:, 1]
                    ).sum()
                    / 2
                )
            self.assertAlmostEqual(
                actual, expected, delta=max(0.15, expected * 0.0001), msg=k
            )
            for vx, h, vz in ground:
                if min(abs(vx), abs(vx - cell), abs(vz), abs(vz + cell)) < 0.00001:
                    pt = round(vx + x, 4), round(y - vz, 4)
                    if pt in boundaries:
                        self.assertAlmostEqual(h, boundaries[pt], delta=0.002)
                    boundaries[pt] = h
        self.assertGreater(len(boundaries), 500)

    def test_burton_belfry_and_crown(self):
        import trimesh

        tower = next(
            f
            for f in self.records.values()
            if f["kind"] == "building"
            and f["tags"].get("name") == "Burton Memorial Tower"
        )
        chunk = next(
            c for c in self.world["chunks"].values() if tower["id"] in c["entities"]
        )
        geometry = trimesh.load_scene(
            DATA / "chunks" / chunk["file"], process=False
        ).geometry
        belfry = geometry["belfry"]
        # One continuous clock photograph on each of the four sides.
        self.assertEqual(len(belfry.faces), 8)
        self.assertAlmostEqual(belfry.extents[1], 49.1 - 120 * 0.3048, places=3)
        crown = geometry["crown"]
        self.assertAlmostEqual(crown.bounds[0, 1], belfry.bounds[1, 1], places=3)
        self.assertAlmostEqual(crown.extents[1], 192 * 0.3048 - 49.1, places=3)
        top = crown.vertices[np.isclose(crown.vertices[:, 1], crown.bounds[1, 1])]
        self.assertTrue(
            np.all(np.ptp(top[:, [0, 2]], axis=0) < belfry.extents[[0, 2]] - 1.8)
        )

    def test_chunk_sources_meshes_and_lods(self):
        collection = DATA / "native" / self.world["cityPack"]
        self.assertEqual(collection.name, f"city-{digest(collection)}.pck")
        report = read("optimization.json")
        for k, chunk in self.world["chunks"].items():
            x, y = map(int, k.split("_"))
            self.assertEqual(chunk["origin"], [x * 160, y * 160])
            self.assertTrue(set(chunk["entities"]).issubset(self.records))
            source = DATA / "chunks" / chunk["file"]
            self.assertEqual(digest(source), chunk["sha256"])
            near = gltf(DATA / "optimized" / chunk["file"])
            far = gltf(DATA / "optimized" / (k + "-far.glb"))
            self.assertTrue(
                (DATA / "native/staging" / (k + ".scn")).stat().st_size > 500
            )
            self.assertLessEqual(
                report[k]["farTriangles"], report[k]["originalTriangles"]
            )
            for doc in (near, far):
                self.assertTrue(doc["meshes"] and doc["materials"])
                self.assertTrue(all("bufferView" in im for im in doc.get("images", [])))
                for mesh in doc["meshes"]:
                    for prim in mesh["primitives"]:
                        accessor = doc["accessors"][prim["attributes"]["POSITION"]]
                        self.assertTrue(
                            np.isfinite(accessor["min"] + accessor["max"]).all()
                        )
                        self.assertGreater(
                            doc["accessors"][prim["indices"]]["count"], 0
                        )
        self.assertLess(
            sum(r["farTriangles"] for r in report.values()),
            0.9 * sum(r["originalTriangles"] for r in report.values()),
        )

    def test_leaf_mask_and_tree_lod(self):
        import io

        path = DATA / "art/street-pass/street-tree.glb"
        doc = gltf(path)
        surfaces = doc["meshes"][0]["primitives"]
        self.assertEqual(len(surfaces), 3)
        triangles = sum(doc["accessors"][p["indices"]]["count"] // 3 for p in surfaces)
        self.assertLess(triangles, 20000)
        self.assertGreater(triangles, 10000)
        leaves = next(m for m in doc["materials"] if m.get("alphaMode") == "MASK")
        texture = doc["textures"][
            leaves["pbrMetallicRoughness"]["baseColorTexture"]["index"]
        ]
        view = doc["bufferViews"][doc["images"][texture["source"]]["bufferView"]]
        with path.open("rb") as f:
            f.seek(12)
            (length,) = struct.unpack("<I", f.read(4))
            f.seek(28 + length + view.get("byteOffset", 0))
            mask = np.asarray(
                Image.open(io.BytesIO(f.read(view["byteLength"]))).getchannel("A")
            )
        self.assertGreater(np.mean(mask < 40), 0.1)
        self.assertGreater(np.mean(mask > 210), 0.1)

    def test_road_paint_follows_both_sides_of_a_grade_break(self):
        from build import Batch
        from road_surface import conform_paint, PAINT_LIFT_M
        from lane_width import section, right_offset

        road = np.array(
            [[[0, 0, 0], [0, 0, 1], [1, 0, 0]], [[1, 0, 0], [0, 0, 1], [1, 1, 1]]]
        )
        paint = Batch()
        paint.face(
            [[0.25, 2, 0.25], [0.25, 2, 0.85], [0.85, 2, 0.85], [0.85, 2, 0.25]],
            [(0, 0), (0, 1), (1, 1), (1, 0)],
        )
        conform_paint(paint, road)
        self.assertGreater(len(paint.faces), 2)
        for x, h, z in paint.vertices:
            self.assertAlmostEqual(h, max(0, x + z - 1) + PAINT_LIFT_M, places=6)
        total, fwd, rev, width, two = section(
            {"lanes": "3", "lanes:forward": "2", "width": "9"}
        )
        self.assertTrue(two)
        self.assertEqual((fwd, rev), (2, 1))
        self.assertEqual(
            [right_offset(width, total, fwd, i) for i in range(fwd)], [0, 3]
        )
        self.assertEqual(-right_offset(width, total, rev, 0), -3)

    def test_street_details_match_geography(self):
        frontages = read("frontages.json")
        self.assertEqual(
            sum(p[0] == "fluted" for group in frontages.values() for p in group), 8
        )
        names = {f["tags"].get("name") for f in self.records.values()}
        signs = [s for group in read("shop-signs.json").values() for s in group]
        self.assertGreater(len(signs), 100)
        self.assertTrue(all(s["text"] in names for s in signs))
        kinds = set()
        for key, group in read("furniture.json").items():
            ix, iy = map(int, key.split("_"))
            for entry in group:
                source = self.records[entry["source"]]
                kinds.add(entry["kind"])
                if entry["kind"] in {"sedan", "hatchback"}:
                    x, _, z = entry["position"]
                    self.assertEqual(source["tags"]["amenity"], "parking")
                    self.assertTrue(
                        shape(source["geometry"]).covers(
                            Point(ix * 160 + x, iy * 160 - z)
                        )
                    )
        self.assertTrue(
            {"bench", "waste_basket", "street_lamp", "sedan", "hatchback"} <= kinds
        )

    def test_authored_assets_and_visual_output(self):
        report = read("library-report.json")
        for name in ("pedestrian", "hiker", "walker"):
            doc = gltf(DATA / "characters" / (name + ".glb"))
            self.assertTrue(doc["skins"] and doc["animations"])
            self.assertEqual(report[name]["invalid_weights"], 0)
        for v in range(1, 4):
            self.assertGreater(
                (DATA / "art" / f"ann_arbor_world_v{v:03}.blend").stat().st_size, 10000
            )
        for v in range(10):
            a = np.asarray(Image.open(DATA / "views" / f"{v:02}.png").convert("RGB"))
            self.assertGreater(a.std(), 15)
        result = read("world-qa.json")
        details = read("road-detail/report.json")
        self.assertGreater(details["turn_arrows"], 0)
        self.assertGreater(details["stop_lines"], 0)
        self.assertGreater(details["curb_m"], 1000)
        self.assertEqual((result["contacts"], result["views"]), (10, 10))
        self.assertGreater(result["traversal_m"], 1000)
        self.assertGreater(result["traversal_contacts"], 70)
        self.assertLess(result["peak_chunks"], result["distinct_chunks"])


if __name__ == "__main__":
    unittest.main()
