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


def test_partial(tmp_path):
    import json

    import cv2
    import pytest

    from vision.records import imported, read_manifest

    file = tmp_path / "manifest.jsonl"
    cv2.imwrite(str(tmp_path / "a.png"), scene(0, 0)[0])
    record = {
        "image": "a.png",
        "license": "fixture",
        "drive": "d1",
        "split": "train",
        "width": W,
        "height": H,
        "objects": [{"label": "car", "box": [10, 3, 24, 22]}],
    }
    file.write_text(json.dumps(record))
    _, obj, mask, lanes, depth, weather = imported(file, "train")
    assert (obj[:, 0] == 1).sum() == 1 and (obj[:, 0] == 0).sum() == 0
    assert (
        np.all(mask == 255)
        and np.all(lanes == 255)
        and np.all(depth == -1)
        and np.all(weather == -1)
    )
    record["polylines"] = [{"side": "left", "points": [[10, 50], [10, 100]]}]
    file.write_text(json.dumps(record))
    lanes = imported(file, "train")[3]
    assert (lanes == 1).any() and np.all(lanes != 0)
    file.write_text(
        json.dumps(record)
        + "\n"
        + json.dumps({**record, "split": "test", "drive": "d2"})
    )
    with pytest.raises(ValueError, match="Duplicate"):
        list(read_manifest(file))
    file.write_text(json.dumps({**record, "width": 1}))
    with pytest.raises(ValueError):
        list(read_manifest(file))


def test_coco_sparse_instances(tmp_path):
    import json

    import cv2

    from vision.records import coco, imported

    doc = {
        "images": [{"id": 1, "file_name": "example.png", "height": H, "width": W}],
        "categories": [{"id": 8, "name": "pedestrian"}],
        "annotations": [
            {
                "image_id": 1,
                "category_id": 8,
                "bbox": [10, 10, 20, 20],
                "segmentation": [[10, 10, 30, 10, 30, 30, 10, 30]],
            }
        ],
    }
    cv2.imwrite(str(tmp_path / "example.png"), scene(1, 0)[0])
    file = tmp_path / "data.jsonl"
    file.write_text(json.dumps(coco(doc, "seq1", "train", "fixture")[0]))
    semantic = imported(file, "train")[2][0]
    assert semantic[10, 10] == 3 and semantic[0, 0] == 255
