import base64
import io
import unittest

import torch
from PIL import Image

from inference import InvalidImage, _maybe_metrics, evaluate_images


def encode(image):
    stream = io.BytesIO()
    image.save(stream, format="PNG")
    return base64.b64encode(stream.getvalue()).decode("ascii")


class RasterComparison(unittest.TestCase):
    def test_shape_mismatch_rejected(self):
        with self.assertRaisesRegex(InvalidImage, "dimensions"):
            _maybe_metrics(torch.zeros(1, 1, 8, 8), encode(Image.new("L", (9, 8))), "cpu")

    def test_known_intensity_difference(self):
        first = encode(Image.new("L", (16, 16), 100))
        second = encode(Image.new("L", (16, 16), 110))
        metrics = evaluate_images(first, second)
        self.assertAlmostEqual(metrics["psnr"], 28.1308, places=3)
        self.assertIsNone(metrics["lpips"])
