import numpy as np
import pytest

from media import Encoder, InvalidVideo, frames, inspect, location


def clip(path, ticks=(0, 3000, 9000, 12000)):
    enc = Encoder(path, {"width": 320, "height": 180, "fps": 30})
    for i, tick in enumerate(ticks):
        enc.write(np.full((180, 320, 3), 50 * i % 255, np.uint8), tick)
    enc.close()
    return path


def test_vfr(tmp_path):
    path = clip(tmp_path / "clip.mp4")
    meta = inspect(path)
    assert meta["codec"] == "h264" and meta["frames"] == 4 and not meta["audio"]
    assert [t for t, _ in frames(path, meta)] == [0, 3000, 9000, 12000]
    assert location({"location": "+42.2-083.7/"})["lon"] == -83.7
    assert location({"location": "+99.5-999.7/"}) is None
    path.write_bytes(b"not a video")
    with pytest.raises(InvalidVideo):
        inspect(path)
