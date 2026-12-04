import base64
import io
import unittest
from unittest.mock import patch

import torch
from fastapi.testclient import TestClient
from PIL import Image

import main
import inference
from inference import InvalidImage, _decode_pil, _maybe_metrics, evaluate_images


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

    def test_image_decode_limits_use_valid_images(self):
        image = encode(Image.new("L", (16, 16), 100))
        self.assertEqual(_decode_pil(f"data:image/png;base64,{image}").size, (16, 16))
        with patch.object(inference, "MAX_BASE64_LENGTH", len(image) - 1):
            with self.assertRaisesRegex(InvalidImage, "file size"):
                _decode_pil(image)
        with patch.object(inference, "MAX_IMAGE_PIXELS", 255):
            with self.assertRaisesRegex(InvalidImage, "resolution"):
                _decode_pil(image)

    def test_public_api_validation_and_model_information_omit_private_values(self):
        client = TestClient(main.app)
        self.addCleanup(client.close)
        invalid_image = {"image": {"test": "private-image-placeholder"}}
        result = client.post("/api/predict", json=invalid_image)
        self.assertEqual(result.status_code, 422)
        self.assertEqual(result.json()["detail"][0]["loc"], ["body", "image"])
        self.assertNotIn("private-image-placeholder", result.text)

        with patch.object(main, "get_model_info", return_value={"source": "/tmp/model/fold.pt", "kind": "local_pt"}):
            result = client.get("/api/model-info")
        self.assertEqual(result.json()["source"], "fold.pt")
