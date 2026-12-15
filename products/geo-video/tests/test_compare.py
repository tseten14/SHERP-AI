import numpy as np
import pytest

from models import Detection
from vision.data import scene
from vision.evaluate import average_precision, pairs
from vision.provider import LocalVision, ready


def test_one_to_one():
    d = Detection(label="car", confidence=0.7, box=(10, 10, 20, 20))
    gt = (0, 10, 10, 20, 20, 1)
    assert [hit for _, hit in pairs([d, d], [gt], 0.5)] == [gt, None]
    assert average_precision([(0.9, True), (0.2, False)], 1) == 1


@pytest.mark.skipif(not ready(), reason="Train and export GeoVision first")
def test_inference_and_reset():
    model = LocalVision()
    for i in (10, 40):
        sample = scene(i, 0)
        model.last = None
        for d in model.infer(sample[0]):
            assert d.box[2] <= 192 and d.box[3] <= 112
        model.decode(0)
        assert model.closeness.shape == (56, 96) and np.all(
            (model.closeness >= 0) & (model.closeness <= 1)
        )
        assert len(model.conditions) == 8
    model.close()
