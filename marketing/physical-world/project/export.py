"""Native HD master, streaming copy, and re-timed campaign cuts."""

from pathlib import Path
import os
import sys
import subprocess
import shutil

C = Path(os.environ["CACHE"])
dest = C / "exports"
dest.mkdir(exist_ok=True)


def ff(*args):
    subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            *map(str, args),
        ],
        check=True,
    )


def encode(kind, secs, image, sound, subtitle, options, chapters=False):
    file = dest / f"SHERP-AI-{kind}.mp4"
    inputs = ["-framerate", "24", "-i", image, "-i", sound, "-i", subtitle]
    if chapters:
        inputs += ["-i", C / "chapters.ffmeta", "-map_chapters", "3"]
    ff(
        *inputs,
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map",
        "2:s",
        "-t",
        secs,
        "-vf",
        "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-c:v",
        "libx264",
        "-threads",
        "8",
        "-g",
        "48",
        *options,
        "-af",
        "anull" if secs == 120 else "volume=1.7dB",
        "-c:a",
        "aac",
        "-b:a",
        "256k",
        "-ar",
        "48000",
        "-c:s",
        "mov_text",
        "-metadata:s:s:0",
        "language=eng",
        "-disposition:s:0",
        "0",
        "-metadata",
        "title=SHERP-AI | Intelligence for the physical world",
        "-movflags",
        "+faststart",
        file,
    )
    print(file.name, file.stat().st_size, flush=True)


if __name__ == "__main__":
    chapters = [
        (0, "Earth"),
        (10, "Explore"),
        (22, "Driving World"),
        (32, "Lead vehicle stop"),
        (45, "Spatial perception"),
        (58, "The network"),
        (69, "Computer vision"),
        (86, "Environmental intelligence"),
        (99, "Real estate"),
        (106, "GeoData Engine"),
        (112, "SHERP-AI"),
        (120, ""),
    ]
    (C / "chapters.ffmeta").write_text(
        ";FFMETADATA1\n"
        + "".join(
            f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={a*1000}\nEND={b*1000}\ntitle={name}\n"
            for (a, name), (b, _) in zip(chapters, chapters[1:])
        )
    )
    captions = dest / "SHERP-AI.srt"
    if "shorts" not in sys.argv:
        shutil.copyfile(C / "home.srt", captions)
        shutil.copyfile(C / "home.vtt", dest / "SHERP-AI.vtt")
        encode(
            "Master",
            120,
            C / "edit/%04d.jpg",
            C / "mix.wav",
            captions,
            ["-preset", "veryfast", "-crf", "14"],
            True,
        )
        encode(
            "Web",
            120,
            C / "edit/%04d.jpg",
            C / "mix.wav",
            captions,
            [
                "-preset",
                "medium",
                "-b:v",
                "5500k",
                "-maxrate",
                "11M",
                "-bufsize",
                "16M",
            ],
            True,
        )
    if "long" not in sys.argv:
        from campaign import cuts

        cuts(encode, dest)
