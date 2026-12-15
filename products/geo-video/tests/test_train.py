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
