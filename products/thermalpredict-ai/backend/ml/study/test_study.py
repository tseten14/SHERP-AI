"""Run with the optional study dependencies installed."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from .adapt import partition
from .evaluate import Scores
from .prepare import CACHE, digest, unique
from .train import completed_trial, patches, split


class Study(unittest.TestCase):
    def test_site_and_date_disjoint(self):
        rows = [
            {"scene": f"scene_{s:02}", "lon": i}
            for s in (3, 4, 5, 9)
            for i in range(10)
        ]
        train, val, cal, test = split(rows)
        self.assertEqual({r["scene"] for r in train}, {"scene_03", "scene_05"})
        self.assertEqual({r["scene"] for r in test}, {"scene_09"})
        self.assertEqual({r["scene"] for r in val + cal}, {"scene_04"})
        self.assertLess(max(r["lon"] for r in val), min(r["lon"] for r in cal))

    def test_corridor_exclusion(self):
        for offset, expected in [
            (30, "test"),
            (80, "buffer"),
            (110, "calibration"),
            (170, "validation"),
            (225, "buffer"),
            (300, "train"),
        ]:
            self.assertEqual(partition({"lon": -83.7435 - offset / 82000}), expected)

    def test_resume_requires_matching_artifact(self):
        with TemporaryDirectory() as tmp:
            checkpoint = Path(tmp) / "rgb.pt"
            checkpoint.write_bytes(b"abc")
            history = {
                "scores": {"rgb": [42]},
                "checkpoints": {"rgb": digest(checkpoint)},
            }
            self.assertTrue(completed_trial(history, "rgb", checkpoint))
            checkpoint.write_bytes(b"xyz")
            self.assertFalse(completed_trial(history, "rgb", checkpoint))

    def test_duplicates(self):
        rows = [
            {"rgb": x, "target": y, "shard": 1, "index": i}
            for i, (x, y) in enumerate([("a", "b"), ("a", "c"), ("d", "b")])
        ]
        rejected = []
        self.assertEqual(list(unique(rows, rejected)), rows[:1])
        self.assertEqual(len(rejected), 2)

    def test_metrics(self):
        y = np.arange(100, dtype="uint8").reshape(10, 10)
        scores = Scores()
        scores.add(y, y + 10, np.ones_like(y), np.full_like(y, 10))
        out = scores.result()
        self.assertEqual(out["rmse"], 10)
        self.assertEqual(out["bias"], 10)
        self.assertEqual(out["coverage"], 1)
        self.assertEqual(out["hotspot_iou"], 1)
        self.assertEqual(out["contrast_cosine"], 1)
        self.assertEqual(out["groups"]["road"]["mae"], 10)
        self.assertEqual(out["groups"]["bin0"]["pixels"], 64)

    def test_cached_augmentation_is_paired(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / CACHE).mkdir()
            pixels = np.random.default_rng(1).integers(
                0, 256, (2, 512, 640, 5), dtype="uint8"
            )
            pixels[:, :, :, 3] = pixels[:, :, :, 0]
            np.save(root / CACHE / "1.npy", pixels)
            rows = [{"shard": 1, "index": i} for i in range(2)]
            a = patches(root, rows, 128, 2)
            np.testing.assert_equal(a[:, :, :, 0], a[:, :, :, 3])
            np.testing.assert_equal(a, patches(root, rows, 128, 2))
