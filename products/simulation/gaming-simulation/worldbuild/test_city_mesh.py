"""Synthetic tests for the authoring geometry. No city data, engine or network."""

from collections import defaultdict
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image, ImageDraw
from shapely import LineString, box

import city_mesh as mesh


class CityMeshTest(unittest.TestCase):
    @staticmethod
    def sample(x, y):
        return 245 + x * 0.002 + y * 0.008 + x * y * 0.0002

    def test_tin_contact_and_seam(self):
        with patch.object(mesh, "terrain", self.sample, create=True):
            west = mesh.Cell(-160, 0)
            east = mesh.Cell(0, 0)
        seam = np.column_stack((np.zeros(200), np.linspace(0, 160, 200)))
        np.testing.assert_allclose(west.z(seam), east.z(seam))
        east.surface("ground", east.tile)
        east.surface("asphalt", box(0, 1, 75, 13), 0.17)
        east.surface("paint", box(0, 5, 75, 5.1), 0.174)
        for name, offset in (("ground", 0), ("asphalt", 0.17), ("paint", 0.174)):
            vertices = east.batches[name][0][0]
            faces = vertices.reshape(-1, 3, 3)
            a, b, c = faces.transpose(1, 0, 2)
            self.assertTrue(np.all(np.cross(c - a, b - a)[:, 1] > 0))
            centers = faces.mean(axis=1)
            np.testing.assert_allclose(
                centers[:, 1] - east.z(centers[:, [0, 2]] * [1, -1]), offset, atol=1e-6
            )

    @staticmethod
    def paint(start, forward):
        buckets = defaultdict(list)
        tags = {
            "highway": "secondary",
            "lanes": "3",
            "lanes:forward": forward,
            "width": "9",
        }
        mesh.roadway(
            LineString([(-23, 10), (310, 10)]),
            tags,
            buckets,
            ImageDraw.Draw(Image.new("RGB", (256, 256))),
            np.array([start, 0]),
        )
        return buckets

    def test_stripes_follow_direction_and_keep_phase(self):
        for forward, yellow, white in [(2, 11.5, 8.5), (1, 8.5, 11.5)]:
            a = self.paint(0, forward)
            b = self.paint(160, forward)
            self.assertAlmostEqual(mesh.union(a["paint"]).centroid.y, yellow)
            self.assertAlmostEqual(mesh.union(a["lane_dash"]).centroid.y, white)
            self.assertTrue(
                mesh.union(a["lane_dash"]).equals(mesh.union(b["lane_dash"]))
            )

    def test_buffered_multi_tile_extent(self):
        cells = list(mesh.tiles(box(-200, -200, 200, 200)))
        self.assertEqual(len(cells), 16)
        self.assertEqual(len({c[0] for c in cells}), 16)
        self.assertTrue(all(c[3] for c in cells))


if __name__ == "__main__":
    unittest.main()
