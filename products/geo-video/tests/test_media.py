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


def test_quicktime_rotation_and_private_metadata(tmp_path):
    import av

    path = tmp_path / "dashboard.mov"
    with av.open(
        str(path), mode="w", format="mov", options={"movflags": "use_metadata_tags"}
    ) as video:
        stream = video.add_stream("libx264", rate=30)
        stream.width = 320
        stream.height = 180
        stream.pix_fmt = "yuv420p"
        stream.set_display_rotation(90)
        video.metadata["com.apple.quicktime.location.ISO6709"] = (
            "+42.2000-083.7000+000.000/"
        )
        image = np.zeros((180, 320, 3), np.uint8)
        image[:60, :60] = 255
        for i in range(3):
            frame = av.VideoFrame.from_ndarray(image, format="bgr24")
            frame.pts = i
            video.mux(stream.encode(frame))
        video.mux(stream.encode())
    info = inspect(path)
    assert info["rotation"] == 90
    assert info["width"] == 180 and info["height"] == 320
    assert info["location"]["lon"] == -83.7
    _, display = next(frames(path, info))
    assert display.shape[:2] == (320, 180)
    assert display[-30, 30].min() > 240
