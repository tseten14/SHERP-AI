import cv2
import numpy as np
import pytest

from models import Detection, NanoDet, Options, is_dashcam_foreground, letterbox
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


def test_dashcam_foreground_does_not_remove_nearby_vehicles():
    hood = Detection(label="car", box=(147, 211, 638, 360), confidence=0.457)
    approaching = Detection(label="car", box=(207, 199, 242, 223), confidence=0.535)
    close_car = Detection(label="car", box=(70, 135, 570, 360), confidence=0.56)
    truck = Detection(label="truck", box=(10, 180, 640, 360), confidence=0.55)
    high_confidence_car = Detection(label="car", box=hood.box, confidence=0.86)
    assert is_dashcam_foreground(hood, 640, 360)
    fog_hood = Detection(label="car", box=(2, 235, 599, 473), confidence=0.38866)
    assert is_dashcam_foreground(fog_hood, 854, 480)
    clipped_hood = Detection(label="car", box=(8, 171, 634, 478), confidence=0.477)
    assert is_dashcam_foreground(clipped_hood, 854, 480)
    weak_match = Detection(label="car", box=(0, 0, 622, 480), confidence=0.297)
    assert is_dashcam_foreground(weak_match, 854, 480)
    tall_car = Detection(label="car", box=(8, 75, 634, 478), confidence=0.477)
    assert not is_dashcam_foreground(tall_car, 854, 480)
    assert not any(
        is_dashcam_foreground(detection, 640, 360)
        for detection in (approaching, close_car, truck, high_confidence_car)
    )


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


def test_camera_pan_and_track_tail():
    from tracking import ImageMotion

    rng = np.random.default_rng(3)
    image = rng.integers(0, 256, (180, 320, 3), dtype=np.uint8)
    pan = ImageMotion()
    assert pan.estimate(image, 0) is None
    delta = pan.estimate(np.roll(image, 8, axis=1), 0.1)
    assert np.allclose(delta, [8, 0], atol=0.3)
    tracker = Tracker(0.5)
    for i in range(16):
        x = 8 * i
        obj = Detection(label="person", confidence=0.8, box=(x, 20, x + 6, 80))
        assert tracker.update([obj], i * 0.1, delta)[0].track == 1
    assert len(obj.trajectory) == 12


def test_cues_are_session_local_and_require_persistence():
    from scene import Events

    events = Events()
    light = Detection(
        label="traffic light",
        box=(1, 2, 6, 15),
        confidence=0.7,
        track=1,
        first_seen=0,
        signal="unknown",
    )
    bike = Detection(
        label="bicycle", box=(36, 1, 56, 20), confidence=0.8, track=2, first_seen=0
    )
    assert not events.update([bike, light], 0, 100)
    bike.box = (46, 1, 66, 20)
    assert len(events.update([bike, light], 0.2, 100)) == 2
    assert not events.update([bike, light], 0.4, 100)
    assert Events().update([light], 0.4, 100) == ["traffic light visible · #1"]


def test_sam3_keeps_a_traffic_queue_and_scans_every_frame():
    from vision.sam3 import _service
    from worker import sam3_frame_stride

    assert sam3_frame_stride("balanced") == 1
    assert sam3_frame_stride("fast") == 1
    svc = _service()
    dets = [
        {
            "label": "car",
            "confidence": 0.9 - i * 0.01,
            "bbox": {"xmin": i, "ymin": 0, "xmax": i + 1, "ymax": 1},
        }
        for i in range(12)
    ]
    assert len(svc._cap_dashcam(dets)) == 12


def test_sam3_rejects_sky_and_full_frame_boxes():
    from vision.sam3 import _plausible_road_box

    assert not _plausible_road_box("car", (0, 0, 640, 40), 640, 360)
    assert not _plausible_road_box("car", (0, 0, 640, 360), 640, 360)
    assert _plausible_road_box("car", (200, 180, 280, 240), 640, 360)
    assert not _plausible_road_box("person", (100, 200, 400, 280), 640, 360)


def test_sam3_boxes_clip_to_frame():
    from vision.sam3 import _clip_box

    assert _clip_box(
        {"xmin": -4, "ymin": -2, "xmax": 50.4, "ymax": 40.6}, 640, 360
    ) == (0, 0, 50, 41)
    assert _clip_box({"xmin": 10, "ymin": 10, "xmax": 10, "ymax": 20}, 640, 360) is None


def test_plate_option_and_face_fallback():
    options = Options(plates=True)
    assert not Options().plates
    image = np.random.default_rng(51).integers(0, 256, (160, 320, 3), dtype=np.uint8)
    car = Detection(label="car", box=(15, 10, 120, 140), confidence=0.8)
    person = Detection(label="person", box=(180, 15, 240, 150), confidence=0.85)
    Redactor(options).apply(image, [car, person])
    assert image[100:130, 20:100].std() < 15
    assert image[20:48, 190:222].std() < 15
