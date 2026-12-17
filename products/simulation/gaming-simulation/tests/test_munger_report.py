"""Timing regressions should be visible even with a high average FPS."""

import unittest

from munger_report import pacing


class PacingTests(unittest.TestCase):
    def test_constant_rate(self):
        report = pacing([8.0] * 300)
        self.assertEqual(report["minimum_frames_in_one_second"], 125)
        self.assertEqual(report["over_16_67ms"], 0)

    def test_hitch_crossing_a_second_boundary(self):
        report = pacing([10.0] * 75 + [500.0] + [10.0] * 75)
        self.assertEqual(report["minimum_frames_in_one_second"], 51)
        self.assertEqual(report["over_16_67ms"], 1)
        self.assertEqual(report["over_33_33ms"], 1)
        self.assertEqual(report["slowest_1pct_ms"], 255)

    def test_long_freeze(self):
        self.assertEqual(pacing([1001.0])["minimum_frames_in_one_second"], 0)

    def test_short_capture_has_no_whole_second(self):
        self.assertIsNone(pacing([10.0, 25.0])["minimum_frames_in_one_second"])

    def test_invalid_times(self):
        for intervals in ([], [0], [-1], [float("inf")], [float("nan")]):
            with self.assertRaises(ValueError):
                pacing(intervals)


if __name__ == "__main__":
    unittest.main()
