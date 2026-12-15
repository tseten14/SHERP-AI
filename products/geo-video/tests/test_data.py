import numpy as np

from vision.data import SPLITS, H, W, pack, scene


def test_split_integrity():
    ids = [i for drives in SPLITS.values() for i in drives]
    assert len(set(ids)) == len(ids)
    for i in ids:
        a = scene(i, 0)
        assert np.array_equal(a[0], scene(i, 0)[0])
        assert pack(*a)[1].shape == (6, H // 8, W // 8)
        for _, x, y, r, b, _ in a[-1]:
            assert 0 <= x < r <= W and 0 <= y < b <= H
