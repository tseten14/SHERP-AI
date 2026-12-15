import cv2
import numpy as np
import pytest

from models import Detection, NanoDet, Options, letterbox
from render import Redactor, blur
from scene import Road
from tracking import Tracker


def test_model_scaling_and_privacy():
    image = np.zeros((360, 640, 3), np.uint8)
    _, restore = letterbox(image)
    assert restore(np.array([[104, 91, 416, 325]])).tolist() == [[160, 0, 640, 360]]
    assert NanoDet().infer(image) == []
    Redactor(Options()).apply(image, [])
    image[28:31, 28:31] = 255
    blur(image, (20, 20, 40, 40))
    assert image.max() < 100


def test_track_gap_and_schema():
    tr = Tracker(0.4)

    def detect(t, x, score=0.8):
        d = Detection(box=(x, 0, x + 30, 40), label="car", confidence=score)
        return tr.update([d], t)

    assert not detect(0, 0, 0.2)
    assert detect(0.1, 0)[0].track == 1
    assert detect(0.2, 5, 0.25)[0].track == 1
    assert not tr.update([], 0.3)
    assert detect(0.4, 15)[0].track == 1
    assert detect(1.2, 15)[0].track == 2
    with pytest.raises(ValueError):
        Detection(label="car", box=(1, 2, 1, 2), confidence=0.3)
    with pytest.raises(ValueError):
        Options(provider="GeoVision")


def test_visible_only():
    road = Road()
    img = np.full((288, 512, 3), 80, np.uint8)
    for x, dx in [(210, -110), (302, 110)]:
        cv2.line(img, (x, 160), (x + dx, 268), (255, 255, 255), 5)
    lanes, center, mask, _ = road.analyze(img, 0, [], Options())
    assert len(lanes) == 2 and center and mask
    assert not road.analyze(img * 0, 0.1, [], Options())[0]
