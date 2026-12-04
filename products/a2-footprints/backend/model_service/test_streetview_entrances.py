import io
import os
import time
import unittest
from unittest.mock import patch

from PIL import Image

import sam3_service


def door_box(xmin, ymin, xmax, ymax, confidence):
    return {
        "label": "door",
        "bbox": {"xmin": xmin, "ymin": ymin, "xmax": xmax, "ymax": ymax},
        "confidence": confidence,
        "polygon": None,
    }


class StreetViewEntranceTests(unittest.TestCase):
    def analyze(self, candidates):
        with io.BytesIO() as image:
            Image.new("RGB", (1020, 820)).save(image, format="PNG")
            with (
                patch.dict(os.environ, {}, clear=True),
                patch.object(sam3_service, "_run_inference_pass", return_value=candidates),
            ):
                return sam3_service._run_detection_inner(
                    image.getvalue(), "streetview", time.perf_counter()
                )["detections"]

    def test_keeps_confident_door_below_middle_of_facade(self):
        door = door_box(603, 454, 634, 537, 0.92)
        detections = self.analyze([door])

        self.assertEqual(len(detections), 1)
        self.assertEqual(detections[0]["label"], "entrance")
        self.assertEqual(detections[0]["bbox"], door["bbox"])

    def test_rejects_foreground_and_upper_story_clutter(self):
        wide_glass = door_box(200, 445, 310, 525, 0.94)
        low_confidence = door_box(603, 454, 634, 537, 0.38)
        near_curb = door_box(450, 640, 490, 710, 0.95)
        upper_story = door_box(800, 150, 830, 225, 0.95)

        self.assertEqual(self.analyze([wide_glass, low_confidence, near_curb, upper_story]), [])
