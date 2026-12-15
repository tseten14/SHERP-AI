"""Run with the local renderer dependencies. No weights or network needed."""
from pathlib import Path
import tempfile
import unittest

import cv2
import numpy as np
from PIL import Image

import render


class RenderTest(unittest.TestCase):
    def setUp(self):
        self.image = Image.fromarray(np.tile(np.arange(192, dtype=np.uint8)[None, :, None], (112, 1, 3)))
        self.depth = np.ones((112, 192), np.float32)
        self.depth[:, :96] = 0.5

    def test_disparity_and_stability(self):
        first, last = render.parallax(self.image, self.depth, "slide", "original", 2)
        self.assertTrue(np.array_equal(first[:, 128:], last[:, 128:]))
        self.assertGreater(np.mean(last[:, :64])-np.mean(first[:, :64]), 4)
        self.assertTrue(np.array_equal(np.array(self.image)[0,:,0], np.arange(192)))

    def test_all_moves_are_finite_and_do_not_sample_beyond_image(self):
        flat = Image.new("RGB", self.image.size, "white")
        for motion in ["push", "slide", "rise", "reveal"]:
            for frame in render.parallax(flat, self.depth, motion, "original", 5):
                self.assertEqual(frame.min(), 255)
                self.assertEqual(frame.shape, (112, 192, 3))

    def test_depth_renderer_does_not_stage(self):
        with self.assertRaises(KeyError):
            render.relight(np.array(self.image), "stage")

    def test_encode_and_decode(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "concept.mp4"
            frames = render.parallax(self.image, self.depth, "push", "gold", 24)
            render.encode(frames, self.image.size, 24, 24, path, 48)
            capture = cv2.VideoCapture(str(path))
            try:
                self.assertEqual(capture.get(cv2.CAP_PROP_FRAME_COUNT), 24)
                self.assertEqual(capture.get(cv2.CAP_PROP_FPS), 24)
                self.assertTrue(capture.read()[0])
            finally:
                capture.release()


if __name__ == "__main__":
    unittest.main()
