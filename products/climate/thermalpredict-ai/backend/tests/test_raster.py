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

    def test_model_failure_keeps_api_live_and_retries_after_cooldown(self):
        model = inference._LoadedModel("/tmp/model/fold.pt", "env_pt", "cpu")
        image = encode(Image.new("RGB", (16, 16)))
        with (
            patch.object(inference, "_model", None),
            patch.object(inference, "_retry_model_at", 0.0),
            patch.object(inference, "_force_cpu", False),
            patch.object(inference, "_resolve_pretrained_source", return_value=(model.source, model.kind)),
            patch.object(inference, "_pick_device", return_value="cpu"),
            patch.object(inference, "monotonic", return_value=1.0) as now,
            patch.object(inference, "_load_model", side_effect=[OSError("private-model-path"), model]) as load,
            TestClient(main.app) as client,
        ):
            self.assertEqual(client.get("/api/health").status_code, 200)
            self.assertFalse(client.get("/api/model-info").json()["loaded"])
            self.assertEqual(client.post("/api/predict", json={"image": "invalid"}).status_code, 422)
            load.assert_not_called()

            for _ in range(2):
                response = client.post("/api/predict", json={"image": image})
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.headers["Retry-After"], str(inference.MODEL_RETRY_SECONDS))
                self.assertNotIn("private-model-path", response.text)
            self.assertEqual(load.call_count, 1)
            self.assertEqual(client.get("/api/health").status_code, 200)

            now.return_value += inference.MODEL_RETRY_SECONDS
            self.assertIs(inference._get_model(), model)
            self.assertTrue(client.get("/api/model-info").json()["loaded"])
            self.assertEqual(load.call_count, 2)

    def test_repeated_mps_failure_notifications_share_one_cpu_fallback(self):
        mps = inference._LoadedModel("/tmp/model/fold.pt", "env_pt", "mps")
        cpu = inference._LoadedModel(mps.source, mps.kind, "cpu")
        with (
            patch.object(inference, "_model", mps),
            patch.object(inference, "_retry_model_at", 0.0),
            patch.object(inference, "_force_cpu", False),
            patch.object(inference, "_resolve_pretrained_source", return_value=(mps.source, mps.kind)),
            patch.object(inference, "_load_model", return_value=cpu) as load,
        ):
            self.assertIs(inference._get_model(after_mps_error=mps), cpu)
            self.assertIs(inference._get_model(after_mps_error=mps), cpu)
            load.assert_called_once_with(mps.source, mps.kind, "cpu")

    def test_unavailable_mps_is_detected_before_checkpoint_io(self):
        with (
            patch.object(torch.backends.mps, "is_available", return_value=False),
            patch.object(inference, "_load_notebook_pt_runtime") as load,
        ):
            with self.assertRaisesRegex(RuntimeError, "requested MPS device is unavailable"):
                inference._load_model("/tmp/model/fold.pt", "env_pt", "mps")
            load.assert_not_called()
