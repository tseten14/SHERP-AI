import pytest

torch = pytest.importorskip("torch")
import numpy as np

from vision.data import pack, scene
from vision.network import GeoVision, losses
from vision.train import batch


def test_repeatable_gradient():
    torch.set_num_threads(1)

    def step():
        torch.manual_seed(31)
        net = GeoVision()
        data = [
            torch.from_numpy(np.stack(col))
            for col in zip(*[pack(*scene(i, 1)) for i in range(3)])
        ]
        image, truth = batch(
            data, torch.arange(3), "cpu", torch.Generator().manual_seed(1)
        )
        outputs = net(image)
        loss = losses(outputs, truth)
        loss.sum().backward()
        assert all(
            p.grad is not None and torch.isfinite(p.grad).all()
            for p in net.parameters()
        )
        return loss

    assert torch.equal(step(), step())


def test_resume_detects_changed_labels():
    from vision.train import fingerprint

    image = torch.ones(1, 3, 24, 24)
    assert fingerprint([image, torch.zeros(1)]) != fingerprint([image, torch.ones(1)])


def test_transfer_resume_and_changed_inputs(tmp_path, monkeypatch):
    from vision import train

    monkeypatch.setattr(train, "LAB", tmp_path)
    rows = [pack(*scene(i, 0)) for i in range(3)]
    arrays = [np.stack(v) for v in zip(*rows)]
    monkeypatch.setattr(train, "cache", lambda split: arrays)
    train.fit(train.arguments(["initial", "--epochs", "1"]))
    args = train.arguments(
        [
            "adapted",
            "--encoder",
            "initial",
            "--encoder-license",
            "own",
            "--freeze-encoder",
            "--epochs",
            "1",
        ]
    )
    train.fit(args)
    args.resume = True
    train.fit(args)
    first = torch.load(
        tmp_path / "initial/latest.pt", map_location="cpu", weights_only=True
    )
    second = torch.load(
        tmp_path / "adapted/latest.pt", map_location="cpu", weights_only=True
    )
    assert second["config"]["frozen"]
    for k, value in first["model"].items():
        if k.startswith("shared."):
            assert torch.equal(value, second["model"][k])
    arrays[2][0, 0, 0] += 1
    with pytest.raises(ValueError, match="identical"):
        train.fit(args)
