"""Exercise the two trained networks without downloading a training set."""
from hashlib import sha256
import json

import numpy as np
import pytest
import torch

from mapdiff_ai.api import DEFAULT_ARTIFACTS, read_artifact
from mapdiff_ai.dataset import MANIFEST
from mapdiff_ai.geometry import FEATURE_NAMES
from mapdiff_ai.model import GeometryChangeNet, probabilities
from mapdiff_ai.train import fit, lab_inputs, version_of


def test_portable_release_is_one_consistent_experiment(tmp_path):
    for name in ("checkpoint.json", "metrics.json", "lab.json"):
        (tmp_path / name).write_bytes((DEFAULT_ARTIFACTS / name).read_bytes())
    artifact = read_artifact(tmp_path, ())
    report = artifact.report
    lab = (tmp_path / "lab.json").read_bytes()
    assert sha256(lab).hexdigest() == report["lab_sha256"]
    assert sha256(MANIFEST.read_bytes()).hexdigest() == report["config"]["data_manifest_sha256"]
    assert version_of(artifact.network) == report["model_version"]
    lab = json.loads(lab)
    base = GeometryChangeNet()
    base.load_state_dict({key: torch.tensor(values) for key, values in lab["base"].items()})
    assert version_of(base) == report["parent_version"] == lab["parent_version"]
    assert version_of(base) != artifact.version
    inputs = lab_inputs()
    for kind in ("crosswalk", "lane_boundary"):
        for key in ("map", "survey", "both"):
            np.testing.assert_allclose(lab["samples"][kind][key], inputs[kind][key], atol=1e-6)
    for stage in report["stages"].values():
        assert stage["selected_epoch"] == min(stage["history"], key=lambda e: e["validation"]["loss"])["epoch"]
    crosswalk = np.array(inputs["crosswalk"]["both"], dtype=np.float32)
    assert probabilities(base, crosswalk)[16, 3] == pytest.approx(0.049, abs=0.0005)
    assert probabilities(artifact.network, crosswalk)[16, 3] == pytest.approx(0.965, abs=0.0005)
    (tmp_path / "checkpoint.json").write_text("{}")
    with pytest.raises(ValueError, match="digest"):
        read_artifact(tmp_path, ((1, 2, 3),))


def test_fine_tuning_keeps_parent_if_validation_regresses():
    parent = GeometryChangeNet()
    for parameter in parent.parameters():
        torch.nn.init.zeros_(parameter)
    original = version_of(parent)
    x = np.zeros((8, len(FEATURE_NAMES)), dtype=np.float32)
    train = (x, np.zeros(8, dtype=np.int64))
    validation = (x, np.ones(8, dtype=np.int64))
    best, stage = fit(parent, train, validation, epochs=2, batch_size=8, learning_rate=0.01,
                      seed=426, device=torch.device("cpu"), fine_tune=True)
    assert stage["history"][0]["validation"]["loss"] < stage["history"][1]["validation"]["loss"]
    assert stage["selected_epoch"] == 0
    assert version_of(best) == version_of(parent) == original
