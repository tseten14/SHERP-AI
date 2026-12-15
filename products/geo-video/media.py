"""MP4/MOV ingestion. All coordinates use display pixels after rotation."""

import re
from fractions import Fraction

import av
import numpy as np

MAX_FRAMES = 108000
MAX_SECONDS = 1800
CLOCK = Fraction(1, 90000)


class InvalidVideo(ValueError):
    pass


def location(metadata):
    for key in ("location", "location-eng", "com.apple.quicktime.location.ISO6709"):
        match = re.fullmatch(
            r"([+-]\d{2}(?:\.\d+)?)([+-]\d{3}(?:\.\d+)?)(?:[+-]\d+(?:\.\d+)?)?/?",
            metadata.get(key, "")[:100],
        )
        if match:
            lat, lon = map(float, match.groups())
            if abs(lat) <= 90 and abs(lon) <= 180:
                return {
                    "lat": lat,
                    "lon": lon,
                    "source": "container ISO 6709",
                    "uncertainty": None,
                }
    return None


def open_video(file):
    if file.read(12)[4:8] != b"ftyp":
        raise InvalidVideo("Expected an MP4 or MOV file.")
    file.seek(0)
    return av.open(
        file,
        format="mov",
        options={
            "enable_drefs": "0",
            "use_absolute_path": "0",
            "err_detect": "explode",
            "max_pixels": "8847360",
        },
    )


def inspect(path):
    with path.open("rb") as file, open_video(file) as video:
        if len(video.streams.video) != 1 or len(video.streams) > 16:
            raise InvalidVideo("Choose a file with one video stream.")
        s = video.streams.video[0]
        if s.codec_context.name not in {"h264", "hevc", "mpeg4", "av1", "vp9"}:
            raise InvalidVideo("Unsupported codec. Try H.264 MP4.")
        if not (
            32 <= s.width <= 4096
            and 32 <= s.height <= 4096
            and s.width * s.height <= 8847360
        ):
            raise InvalidVideo("Resolution exceeds 4K or is too small.")
        if s.sample_aspect_ratio and s.sample_aspect_ratio != 1:
            raise InvalidVideo("Convert anamorphic footage to square pixels.")
        duration = (
            float(s.duration * s.time_base)
            if s.duration
            else (video.duration or 0) / av.time_base
        )
        fps = float(s.average_rate or s.guessed_rate or 0)
        frames = s.frames or round(duration * fps)
        if not (
            0 < duration <= MAX_SECONDS and 0 < fps <= 120 and 0 < frames <= MAX_FRAMES
        ):
            raise InvalidVideo(
                "Check duration and frame rate. Limit 30 minutes, 108000 frames, 120 fps."
            )
        s.thread_count = 2
        frame = next(video.decode(s), None)
        if (
            frame is None
            or frame.is_corrupt
            or frame.pts is None
            or frame.rotation % 90
        ):
            raise InvalidVideo("Cannot decode the first frame or rotation.")
        w, h = s.width, s.height
        if frame.rotation % 180:
            w, h = h, w
        return {
            "width": w,
            "height": h,
            "duration": duration,
            "frames": frames,
            "fps": fps,
            "rotation": frame.rotation,
            "codec": s.codec_context.name,
            "bitrate": video.bit_rate or None,
            "audio": bool(video.streams.audio),
            "location": location(video.metadata),
            "variable_rate": None,
        }


def frames(path, info):
    with path.open("rb") as file, open_video(file) as video:
        stream = video.streams.video[0]
        stream.thread_count = 2
        last = -1
        for i, frame in enumerate(video.decode(stream)):
            if (
                frame.is_corrupt
                or frame.pts is None
                or i >= MAX_FRAMES
                or frame.rotation != info["rotation"]
            ):
                raise InvalidVideo("Corrupt frame, missing timestamp or stream change.")
            if not i:
                start = frame.pts * frame.time_base
            tick = round((frame.pts * frame.time_base - start) / CLOCK)
            if tick <= last or tick * CLOCK > MAX_SECONDS:
                raise InvalidVideo("Invalid or non-increasing presentation time.")
            last = tick
            image = np.rot90(frame.to_ndarray(format="bgr24"), frame.rotation // 90)
            if image.shape[:2] != (info["height"], info["width"]):
                raise InvalidVideo("Variable resolution is unsupported.")
            yield tick, np.ascontiguousarray(image)
        if last < 0 or (stream.frames and i + 1 < stream.frames):
            raise InvalidVideo("Truncated video.")


class Encoder:
    def __init__(self, path, info):
        self.out = av.open(
            str(path), "w", format="mp4", options={"movflags": "+faststart"}
        )
        self.stream = self.out.add_stream(
            "libx264", rate=Fraction(info["fps"]).limit_denominator(1001)
        )
        self.stream.width = info["width"] + (info["width"] % 2)
        self.stream.height = info["height"] + (info["height"] % 2)
        self.stream.pix_fmt = "yuv420p"
        self.stream.codec_context.time_base = CLOCK
        self.stream.thread_count = 2
        self.stream.options = {"preset": "veryfast", "crf": "20", "bf": "0"}

    def write(self, image, tick):
        h, w = image.shape[:2]
        if h % 2 or w % 2:
            image = np.pad(image, ((0, h % 2), (0, w % 2), (0, 0)), mode="edge")
        frame = av.VideoFrame.from_ndarray(image, format="bgr24")
        frame.pts = tick
        frame.time_base = CLOCK
        self.out.mux(self.stream.encode(frame))

    def close(self):
        self.out.mux(self.stream.encode())
        self.out.close()
