"""Export checks for the Depth Anything 3 pipeline. No model download."""

import importlib.util
import tempfile
import unittest
from pathlib import Path

import numpy as np

_spec = importlib.util.spec_from_file_location(
    "depth_anything3", Path(__file__).with_name("depth-anything3.py")
)
_module = importlib.util.module_from_spec(_spec)
assert _spec and _spec.loader
_spec.loader.exec_module(_module)
apply_exclusion = _module.apply_exclusion
cache_id = _module.cache_id
camera_points = _module.camera_points
export_view = _module.export_view
metric_depth = _module.metric_depth
world_points = _module.world_points


class DepthExportTest(unittest.TestCase):
    def test_exclusion_mask_removes_marked_pixels(self):
        confidence = np.ones((2, 2), np.float32)
        masked = apply_exclusion(confidence, np.array([[0, 255], [0, 0]], np.uint8))
        self.assertEqual(float(masked[0, 1]), 0)
        self.assertEqual(float(masked[0, 0]), 1)

    def test_metric_scale_and_confidence(self):
        scaled = metric_depth(np.array([[300.0]], np.float32), 500.0)
        self.assertAlmostEqual(float(scaled[0, 0]), 500.0)
        depth = np.array([[1.0, 2.0], [3.0, 0.0]], np.float32)
        confidence = np.array([[0.9, 0.2], [0.8, 0.9]], np.float32)
        intrinsics = np.array(
            [[100.0, 0.0, 0.5], [0.0, 100.0, 0.5], [0.0, 0.0, 1.0]], np.float32
        )
        points, pixels = camera_points(depth, intrinsics, confidence, 0.5)
        self.assertEqual(len(points), 2)
        self.assertEqual(pixels.tolist(), [[0, 0], [1, 0]])

    def test_world_transform_and_cached_export(self):
        identity = np.array(
            [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0]],
            np.float32,
        )
        moved = world_points(np.array([[1.0, 2.0, 3.0]], np.float32), identity)
        self.assertAlmostEqual(float(moved[0, 2]), 3.0)
        depth = np.full((9, 9), 4.0, np.float32)
        confidence = np.full((9, 9), 0.9, np.float32)
        confidence[1, 1] = 0.1
        intrinsics = np.array(
            [[50.0, 0.0, 4.0], [0.0, 50.0, 4.0], [0.0, 0.0, 1.0]], np.float32
        )
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            first = export_view(folder, depth, confidence, intrinsics, identity, 0.5, 4)
            self.assertGreater(first["points"], 0)
            self.assertGreater(first["triangles"], 0)
            self.assertTrue((folder / "ground.glb").exists())
            self.assertTrue((folder / "depth.npz").exists())
            image = folder / "frame.png"
            image.write_bytes(b"street")
            stamp = cache_id([image], "depth-anything/DA3-BASE", False, 0.5)
            self.assertEqual(
                stamp, cache_id([image], "depth-anything/DA3-BASE", False, 0.5)
            )
            self.assertNotEqual(
                stamp, cache_id([image], "depth-anything/DA3-BASE", True, 0.5)
            )


if __name__ == "__main__":
    unittest.main()
