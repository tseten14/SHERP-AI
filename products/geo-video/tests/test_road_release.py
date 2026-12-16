from pathlib import Path

import cv2
import numpy as np

from tracking import iou
from vision.road_provider import RoadVision, letterbox, objects


def test_object_coordinates_and_unsupported_classes():
    for height, width in [(360, 641), (641, 360)]:
        _, (x, y, sx, sy) = letterbox(np.zeros((height, width, 3), np.uint8))
        expected = np.array([21, 32, 81, 92])
        outputs = np.zeros((1, 84, 2), np.float32)
        outputs[0, :4, :] = np.array([x + 51 * sx, y + 62 * sy, 60 * sx, 60 * sy])[
            :, None
        ]
        outputs[0, 6, :] = 0.81
        outputs[0, 4 + 41, 1] = 0.92
        detections = objects(outputs, (x, y, sx, sy), (height, width), 0.35)
        assert len(detections) == 1 and detections[0].label == "car"
        assert np.array_equal(detections[0].box, expected)


def test_bundled_geovision_finds_cars_and_paint():
    source = Path(__file__).resolve().parents[1] / "ui/samples/kranj-dashcam-sample.mp4"
    cap = cv2.VideoCapture(str(source))
    model = RoadVision(0.35)
    try:
        cap.set(cv2.CAP_PROP_POS_FRAMES, 132)
        ok, image = cap.read()
        assert ok
        detections = model.infer(image)
        cars = [np.asarray(d.box) for d in detections if d.label == "car"]
        for truth in ([205, 198, 244, 225], [289, 199, 309, 217]):
            assert max(iou(box, np.array(truth)) for box in cars) > 0.5
        assert all(box[1] > 100 and box[3] < 300 for box in cars)
        boundaries, center, _, _ = model.decode(4.4)
        assert {b.side for b in boundaries} == {"left", "right"} and center
        assert all(p[1] < 304 for b in boundaries for p in b.points)
    finally:
        cap.release()
        model.close()
