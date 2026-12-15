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
