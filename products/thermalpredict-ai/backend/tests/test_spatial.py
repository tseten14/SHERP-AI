import base64
import io
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import torch
from fastapi.testclient import TestClient
from PIL import Image

import inference
import main
from spatial import FORMAT, SpatialNet, load_spatial


def encode(image):
    data = io.BytesIO()
    image.save(data, format="PNG")
    return base64.b64encode(data.getvalue()).decode()


class SpatialAPI(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "test.spatial.pt"
        self.ckpt = {
            "format": FORMAT,
            "weights": SpatialNet().state_dict(),
            "vegetation": True,
            "scale": 1.2,
            "bounds": [[0.1] * 6, [0.9] * 6],
        }
        torch.save(self.ckpt, self.path)

    def test_invalid_calibration_fails_closed(self):
        self.ckpt["scale"] = float("nan")
        torch.save(self.ckpt, self.path)
        with self.assertRaises(ValueError):
            load_spatial(self.path, "cpu")

    def test_explicit_checkpoint_and_shape(self):
        with patch.dict(inference.os.environ, THERMALGEN_CHECKPOINT=str(self.path)):
            self.assertEqual(
                inference._resolve_pretrained_source(), (str(self.path), "spatial")
            )
        model = inference._load_model(str(self.path), "spatial", "cpu")
        with patch.object(inference, "_model", model), TestClient(main.app) as client:
            image = encode(Image.new("RGB", (801, 301)))
            response = client.post("/api/predict", json={"image": image})
            self.assertEqual(response.status_code, 200)
            output = response.json()
            self.assertNotIn(self.tmp.name, response.text)
            info = output["raster"]
            self.assertEqual((info["grid_width"], info["grid_height"]), (640, 240))
            self.assertIsNone(info["temperature_calibration"])
            self.assertEqual(info["training_palette"], "WhiteHot")
            self.assertTrue(info["outside_training_range"])
            for key, mode in [
                ("intensity_png", "L"),
                ("thermal_image", "RGB"),
                ("interval_radius_png", "L"),
            ]:
                im = Image.open(io.BytesIO(base64.b64decode(output[key])))
                self.assertEqual(im.size, (801, 301))
                self.assertEqual(im.mode, mode)
            mismatch = encode(Image.new("L", (801, 302)))
            result = client.post(
                "/api/predict", json={"image": image, "ground_truth_thermal": mismatch}
            )
            self.assertEqual(result.status_code, 422)

    def test_reference_is_never_a_predictor(self):
        model = inference._load_model(str(self.path), "spatial", "cpu")
        for size in [(1, 1), (43, 27)]:
            image = Image.new("RGB", size)
            plain = inference._predict_once(model, image, None, None)
            scored = inference._predict_once(model, image, encode(image), None)
            self.assertEqual(plain["intensity_png"], scored["intensity_png"])
            self.assertEqual(
                plain["interval_radius_png"], scored["interval_radius_png"]
            )
            self.assertIsNotNone(scored["psnr"])
            standalone = inference.evaluate_images(
                scored["intensity_png"], encode(image)
            )
            self.assertEqual(scored["psnr"], standalone["psnr"])
            self.assertEqual(scored["ssim"], standalone["ssim"])
