"""Small mapped-road fixtures independent of the private city data."""

import unittest

from shapely.geometry import LineString, Point, mapping
from shapely.ops import unary_union

from markings import dividers, stop_span
from street_finish import patches


def road(key, start, end, **tags):
    return dict(
        id=key,
        kind="road",
        geometry=mapping(LineString([start, end])),
        tags={"highway": "tertiary", **tags},
    )


def paint(features, network=None):
    return unary_union([g for _, g in dividers(features, network or {"edges": []})])


class MarkingsTest(unittest.TestCase):
    def test_segmentation_and_cell_boundaries_do_not_reset_phase(self):
        lane = {"oneway": "yes", "lanes": "2"}
        full = paint([road("a", (132, 0), (191, 0), **lane)])
        split = paint(
            [
                road("a", (132, 0), (160, 0), **lane),
                road("b", (160, 0), (191, 0), **lane),
            ]
        )
        self.assertAlmostEqual(full.symmetric_difference(split).area, 0.0)
        self.assertTrue(split.contains(Point(160, 0)))

    def test_shared_turn_has_solid_outer_and_broken_inner_lines(self):
        tags = {
            "lanes": "3",
            "lanes:both_ways": "1",
            "lanes:forward": "1",
            "lanes:backward": "1",
        }
        strips = list(dividers([road("a", (0, 0), (45, 0), **tags)], {"edges": []}))
        self.assertEqual({style for style, _ in strips}, {"paint"})
        g = unary_union([item for _, item in strips])
        for sign in (-1, 1):
            self.assertTrue(g.contains(Point(5, sign * 1.69)))
            self.assertTrue(g.contains(Point(1, sign * 1.46)))
            self.assertFalse(g.contains(Point(5, sign * 1.46)))

    def test_cut_crossing_and_motor_junction_but_leave_other_grades(self):
        features = [
            road("a", (-40, 0), (40, 0)),
            road("b", (0, 0), (0, 30)),
            road("c", (20, -12), (20, 12), highway="footway", footway="crossing"),
        ]
        network = {
            "edges": [
                dict(source=source, mode="motor", a=a, b=b)
                for source, a, b in [("a", 0, 1), ("a", 1, 2), ("b", 1, 3)]
            ],
            "nodes": {1: [0, 0]},
        }
        g = paint(features, network)
        self.assertFalse(g.intersects(Point(0, 0).buffer(4.0)))
        self.assertFalse(g.intersects(Point(20, 0).buffer(1.4)))
        self.assertTrue(g.contains(Point(12, 0.115)))
        features[1]["tags"]["bridge"] = "yes"
        self.assertTrue(paint(features, network).contains(Point(0, 0.115)))
        self.assertTrue(paint([road("x", (0, 0), (20, 0), tunnel="yes")]).is_empty)

    def test_stop_bar_uses_directed_width(self):
        tags = {"width": "10.5", "lanes": "3", "lanes:forward": "2"}
        self.assertAlmostEqual(stop_span(tags, "backward")[0], 1.93)
        self.assertAlmostEqual(stop_span(tags, "forward")[0], -1.57)
        self.assertEqual(stop_span(tags, "forward")[1], stop_span(tags, "backward")[1])

    def test_damage_is_reproducible(self):
        self.assertEqual(patches().tobytes(), patches().tobytes())


if __name__ == "__main__":
    unittest.main()
