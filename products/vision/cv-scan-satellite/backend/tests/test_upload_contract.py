import io
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

import main


def image_bytes(format):
    stream = io.BytesIO()
    Image.new("RGB", (12, 8)).save(stream, format=format)
    return stream.getvalue()


class UploadContract(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.addCleanup(self.client.close)

    def test_supported_images_reach_detection(self):
        for format, mime in main.UPLOAD_FORMATS.items():
            with self.subTest(format=format), patch.object(main, "run_smp_building_detection") as model:
                model.return_value = {"detections": []}
                data = image_bytes(format)
                response = self.client.post("/detect?mode=satellite", files={"file": ("upload", data, mime)})
                self.assertEqual(response.status_code, 200)
                model.assert_called_once_with(data, mode="satellite")

    def test_both_image_routes_enforce_upload_policy_before_model_work(self):
        data = image_bytes("PNG")
        for route in ("/detect", "/export/gis"):
            with self.subTest(route=route):
                files = {"file": ("upload.png", data, "image/png")}
                with patch.object(main, "MAX_IMAGE_BYTES", len(data) - 1):
                    self.assertEqual(self.client.post(route, files=files).status_code, 413)
                with patch.object(main, "MAX_IMAGE_PIXELS", 95):
                    self.assertEqual(self.client.post(route, files=files).status_code, 413)
                mismatch = {"file": ("upload.jpg", data, "image/jpeg")}
                self.assertEqual(self.client.post(route, files=mismatch).status_code, 415)
                empty = {"file": ("upload.png", b"", "image/png")}
                self.assertEqual(self.client.post(route, files=empty).status_code, 400)

    def test_export_preserves_verified_capture_dimensions(self):
        bounds = "west=-30&south=60&east=30&north=80"
        data = image_bytes("PNG")
        with patch.object(main, "build_gis_response", return_value=main.Response()) as export:
            response = self.client.post(
                f"/export/gis?{bounds}&bundle=false",
                files={"file": ("upload.png", data, "image/png")},
            )
        self.assertEqual(response.status_code, 200)
        export.assert_called_once_with(data, main.GeorefBounds(-30, 60, 30, 80, 12, 8), False)
