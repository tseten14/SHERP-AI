"""Synthetic source-glTF checks for the offline façade builder."""

import math
from types import SimpleNamespace
import unittest

import numpy as np
from shapely import STRtree
from shapely.geometry import LineString, box

from facade_detail import panels, relief


def quad(u0=0, u1=1, v0=0, v1=1, plane=0):
    return SimpleNamespace(
        faces=np.array([[0, 1, 2], [0, 2, 3]]),
        vertices=np.array(
            [
                [u0 * 6, v0 * 3.4, plane],
                [u1 * 6, v0 * 3.4, plane],
                [u1 * 6, v1 * 3.4, plane],
                [u0 * 6, v1 * 3.4, plane],
            ]
        ),
        visual=SimpleNamespace(uv=np.array([[u0, v0], [u1, v0], [u1, v1], [u0, v1]])),
    )


class FacadeDetailTest(unittest.TestCase):
    def setUp(self):
        # Local positive Z is south, map positive Y is north.
        self.street = STRtree([LineString([(-2, -4), (12, -4)])])
        self.empty = STRtree([])

    def build(self, mesh, style="red"):
        return [
            part
            for panel in panels(mesh)
            for part in relief(style, panel, (0, 0), self.street, self.empty)
        ]

    def test_recess_keeps_original_sill_and_sash_depths(self):
        parts = self.build(quad(0.09, 0.264, 0.115, 0.846, -0.12))
        self.assertTrue(parts)
        sash = next(p for p in parts if p[6] == 0.05)
        self.assertAlmostEqual(sash[2], -0.12 - 0.012 + 0.025, places=4)
        sill = next(p for p in parts if p[6] > 0.20)
        self.assertLess(sill[2] - sill[6] / 2, -0.12)
        self.assertGreater(sill[2] + sill[6] / 2, 0)
        self.assertEqual(self.build(quad(0.09, 0.264, 0.115, 0.116)), [])

    def test_clipped_panels_do_not_cross_chunk_seam(self):
        for style in ("cream", "red", "office"):
            left = self.build(quad(0, 0.5), style)
            right = self.build(quad(0.5, 1), style)
            self.assertTrue(left and right)
            self.assertTrue(all(p[0] + p[4] / 2 <= 3.0001 for p in left))
            self.assertTrue(all(p[0] - p[4] / 2 >= 2.9999 for p in right))

    def test_style_geometry_is_repeatable_and_avoids_solid_walls(self):
        results = []
        for style in ("bank", "cafe", "storefront"):
            mesh = quad()
            parts = self.build(mesh, style)
            self.assertEqual(parts, self.build(mesh, style))
            self.assertTrue(all(p[1] + p[5] / 2 < 2.9 for p in parts))
            self.assertTrue(all(math.isfinite(n) for p in parts for n in p[:7]))
            results.append(parts)
        self.assertNotEqual(results[0], results[1])
        self.assertNotEqual(results[1], results[2])
        blocked = STRtree([box(0, -2, 6, 0)])
        panel = next(panels(quad()))
        self.assertEqual(relief("cafe", panel, (0, 0), self.street, blocked), [])
        self.assertEqual(relief("red", panel, (0, 0), self.empty, self.empty), [])


if __name__ == "__main__":
    unittest.main()
