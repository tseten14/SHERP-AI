import hashlib
import json

import numpy as np
import pytest

pytest.importorskip("torch")

from vision.damage_train import ROOT, grid, score
from vision.rdd import INDEX


def test_voc_projection():
    xml = b"""<annotation><size><width>100</width><height>50</height></size>
    <object><name>D40</name><bndbox><xmin>50</xmin><ymin>25</ymin>
    <xmax>100</xmax><ymax>50</ymax></bndbox></object></annotation>"""
    y, counts = grid(xml, (50, 100))
    assert (
        y[3, 12:, 12:].sum() == 144
        and y.sum() == 144
        and counts.tolist() == [0, 0, 0, 1]
    )
    with pytest.raises(ValueError):
        grid(xml, (100, 100))
    truth = np.stack((y, np.zeros_like(y)))
    validation = score(truth, truth)
    test = score(truth, np.ones_like(truth), validation)
    assert validation["D40"]["iou"] == 1
    assert test["D40"]["false_positive_frames"] == 1


@pytest.mark.skipif(
    not (ROOT / "release.json").exists(), reason="No local pavement run"
)
def test_pavement_integrity():
    report = json.loads((ROOT / "release.json").read_text())
    for p, key in [
        (INDEX, "data"),
        (ROOT / "best.safetensors", "checkpoint"),
        (ROOT / "model.onnx", "onnx"),
    ]:
        assert hashlib.sha256(p.read_bytes()).hexdigest() == report[key + "_sha256"]
    assert report["onnx_max_delta"] < 0.001
