from pathlib import Path
from hashlib import sha256
import os
import json
import subprocess
import sys
import re
import av
import numpy as np

cache = Path(os.environ["CACHE"])
dest = cache / "exports"


def verify_captions(p, duration):
    def millis(stamp):
        h, m, s, ms = map(int, re.split("[:,.]", stamp))
        return ((60 * h + m) * 60 + s) * 1000 + ms

    srt = p.with_suffix(".srt") if duration < 120 else dest / "SHERP-AI.srt"
    expected = []
    for cue in srt.read_text().strip().split("\n\n"):
        index, interval, *words = cue.splitlines()
        start, end = map(millis, interval.split(" --> "))
        assert int(index) == len(expected) + 1 and 0 <= start < end <= duration * 1000
        assert not expected or start >= expected[-1][1]
        expected.append((start, end, "\n".join(words)))
    if duration == 120:
        vtt = (dest / "SHERP-AI.vtt").read_text().strip().split("\n\n")
        assert vtt[0] == "WEBVTT"
        web = []
        for block in vtt[1:]:
            interval, *words = block.splitlines()
            start, end = map(millis, interval.split(" --> "))
            web.append((start, end, "\n".join(words)))
        assert web == expected
    embedded = []
    with av.open(p) as movie:
        for packet in movie.demux(subtitles=0):
            raw = bytes(packet)
            size = int.from_bytes(raw[:2], "big")
            if size:
                start = packet.pts * packet.time_base * 1000
                end = start + packet.duration * packet.time_base * 1000
                embedded.append((start, end, raw[2 : 2 + size].decode()))
    assert expected and embedded == expected
    return len(expected)


def inspect(name):
    p = dest / f"SHERP-AI-{name}.mp4"
    duration = {"Master": 120, "Web": 120, "15s": 15, "30s": 30}[name]
    size = (1080, 1920) if duration == 15 else (1920, 1080)
    with av.open(p) as inp:
        v = inp.streams.video[0]
        a = inp.streams.audio[0]
        assert v.average_rate == 24 and v.frames == 24 * duration
        assert v.duration * v.time_base == a.duration * a.time_base == duration
        assert (v.width, v.height) == size and v.codec_context.name == "h264"
        assert (
            a.sample_rate == 48000
            and a.channels == 2
            and len(inp.streams.subtitles) == 1
        )
        if duration == 120:
            assert inp.streams.data[0].frames == 11
        v.thread_type = "AUTO"
        prev = None
        run = 0
        worst = 0
        black = []
        diff = []
        for i, frame in enumerate(inp.decode(v)):
            assert frame.pts * frame.time_base * 24 == i
            sm = (
                frame.reformat(width=192, height=108, format="gray")
                .to_ndarray()
                .astype("f")
            )
            if sm.mean() < 4:
                black.append(i)
            if prev is not None:
                val = float(np.mean(np.abs(sm - prev)))
                diff.append(val)
                run = run + 1 if val < 0.07 else 0
                worst = max(worst, run)
            prev = sm
        assert i + 1 == duration * 24
        assert not [f for f in black if 15 < f < 24 * duration - 16]
    report = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-nostdin",
            "-xerror",
            "-i",
            str(p),
            "-vn",
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ],
        stderr=subprocess.PIPE,
        text=True,
        check=True,
    ).stderr.split("Summary:")[-1]
    lufs = float(re.search(r"I:\s+([-\d.]+) LUFS", report)[1])
    peak = float(re.search(r"Peak:\s+([-\d.]+) dBFS", report)[1])
    assert -23 < lufs < -12 and peak < 0
    (cache / (name + "-motion.json")).write_text(json.dumps(diff))
    with p.open("rb") as f:
        digest = sha256()
        while chunk := f.read(1024 * 1024):
            digest.update(chunk)
    return dict(
        file=p.name,
        bytes=p.stat().st_size,
        seconds=duration,
        frames=i + 1,
        size=size,
        lufs=lufs,
        caption_cues=verify_captions(p, duration),
        true_peak_dB=peak,
        quietest_run_frames=worst,
        sha256=digest.hexdigest(),
    )


if __name__ == "__main__":
    results = []
    for name in sys.argv[1:] or ["Master", "Web", "30s", "15s"]:
        results.append(inspect(name))
        print(results[-1], flush=True)
    if len(results) == 4:
        (cache / "checks.json").write_text(json.dumps(results, indent=2) + "\n")
