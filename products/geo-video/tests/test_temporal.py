import numpy as np
import pytest

from models import Boundary, Options
from temporal import Camera, Lamps, Review, closing, forecast, ground, lateral_offset


def test_closing_and_prediction():
    def series(v, x=0, lateral=0):
        return [(i / 10, x + lateral * i / 10, 15 + v * i / 10) for i in range(6)]

    assert closing(series(-5))["ttc_s"] == pytest.approx(2.5)
    for samples in (
        series(0),
        series(2),
        series(-5, 2),
        series(-5, lateral=1),
        series(-5)[:2],
    ):
        assert closing(samples) is None
    assert forecast(series(-5))["center_px"] == [0, 10]
    assert ground(None, (40, 30, 60, 70), 100, 100) is None
    cam = Camera(focal_px=100, height_m=1.5, pitch_deg=0)
    assert ground(cam, (40, 30, 60, 70), 100, 100) == pytest.approx((0, 7.5))
    assert ground(cam, (40, 10, 60, 40), 100, 100) is None


def test_events():
    review = Review(Options(aligned_imu=True))
    lines = [
        Boundary(side=s, points=[(x, 40), (x, 90)], confidence=0.7, marking="white")
        for x, s in [(10, "left"), (45, "right")]
    ]
    assert lateral_offset(lines, 100, None) > 0.45
    for i in range(12):
        review.update(np.zeros((100, 100, 3)), i / 10, i, [], lines, {"ax": -5})
    assert len(review.events) == 2 and review.events[0]["last_frame"] == 11
    assert not Review(Options()).update(np.zeros((100, 100, 3)), 0.1, 1, [], [], None)


@pytest.mark.parametrize(
    "pattern", ["paired red brightening", "left image blink", "unknown"]
)
def test_lamp_sequence(pattern):
    lamps = Lamps()
    seen = set()
    for i in range(30):
        image = np.full((24, 48, 3), 32, np.uint8)
        if pattern == "paired red brightening" and 10 <= i <= 16:
            image[8:16, :, 2] = 255
        if pattern == "left image blink" and i % 6 in (2, 3):
            image[8:16, :15, 2] = 255
        if pattern == "unknown" and i > 8:
            image[:] = 255
        seen.add(lamps.update(image, i / 10))
    assert pattern in seen
    if pattern == "unknown":
        assert len(seen) == 1


def test_geometry_needs_baseline_and_parallax():
    from tracking import relative_pose

    rng = np.random.default_rng(11)
    pixels = rng.uniform([30, 20], [610, 340], size=(98, 2))
    depth = rng.uniform(4, 18, (98, 1))
    cam = Camera(focal_px=500, height_m=1.5, pitch_deg=1)
    moved = (pixels - [320, 180]) * depth / (depth - 0.8) + [320, 180]
    assert relative_pose(pixels, moved, None, 640, 360) is None
    assert relative_pose(pixels, pixels + 5, cam, 640, 360) is None
    estimate = relative_pose(pixels, moved, cam, 640, 360)
    assert estimate["direction_unit"][2] > 0.98
    assert "speed" not in estimate


def test_forecast_evaluation_is_conditional():
    from vision.replay import START, displacements

    obs = {
        "label": "car",
        "confidence": 0.9,
        "box": [293, 200, 310, 215],
        "forecast": {
            "fit_center_px": [302, 207.5],
            "center_px": [302, 207.5],
            "horizon_s": 0.5,
        },
    }
    row = {"frame_index": 330 - START, "detections": [obs]}
    report = displacements([row])
    assert report["eligible"] == 2 and report["matched_predictions"] == 1
    assert report["ADE_px"] < 1
    assert displacements([{**row, "detections": []}])["FDE_px"] is None


def test_uncertainty_and_event_rearming():
    review = Review(Options(aligned_imu=True))
    for i in range(50):
        active = 2 <= i < 12 or 30 <= i < 44
        review.update(
            np.zeros((24, 48, 3), np.uint8),
            i / 10,
            i,
            [],
            [],
            {"ax": -5 if active else 0},
        )
    assert [(e["first_frame"], e["last_frame"]) for e in review.events] == [
        (2, 11),
        (30, 43),
    ]
    assert all(
        e["status"] == "review only" and e["confidence"] == "uncalibrated"
        for e in review.events
    )
