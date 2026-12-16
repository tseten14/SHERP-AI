"""Record the offline comparison in a fresh private folder on the prepared Mac."""

from argparse import ArgumentParser
from pathlib import Path
import os
import re
import shutil
import subprocess

TESTS = Path(__file__).resolve().parent
POLICY = ["/usr/bin/sandbox-exec", "-f", str(TESTS / "offline.sb")]
CLIPS = {
    "review": ("10-2", "10-0", "0-2", "0-0", "8-0", "0-5", "10-5", "0-6"),
    "control": ("0-2", "8-0"),
}


def record(build, dest, script, args, log):
    command = [
        *POLICY,
        build / "tools/Godot.app/Contents/MacOS/Godot",
        "--path",
        build / "native",
        "--audio-driver",
        "Dummy",
        "--disable-render-loop",
        "--fixed-fps",
        "24" if script == "drive" else "60",
        "--script",
        TESTS / f"liberty_{script}.gd",
        "--",
        dest,
        *args,
    ]
    dest.mkdir(parents=True, exist_ok=False)
    with (dest / log).open("w") as output:
        subprocess.run(
            command,
            env={**os.environ, "SHERPAI_GAME_DATA": str(build / "data")},
            stdout=output,
            stderr=subprocess.STDOUT,
            check=True,
            timeout=300,
        )
    messages = (dest / log).read_text()
    if "ERROR:" in messages:
        raise RuntimeError(dest / log)
    return messages


def movie(build, dest, ffmpeg):
    log = record(build, dest, "drive", dest.name.split("-"), "frames.log")
    end = re.search(r"^END (.+)$", log, re.MULTILINE)
    if not end:
        raise RuntimeError(dest / "frames.log")
    print(dest.name, end[1], flush=True)
    subprocess.run(
        [
            *POLICY,
            ffmpeg,
            "-nostdin",
            "-n",
            "-loglevel",
            "error",
            "-framerate",
            "24",
            "-i",
            dest / "%05d.jpg",
            "-c:v",
            "libx264",
            "-threads",
            "4",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "17",
            "-movflags",
            "+faststart",
            dest.with_suffix(".mp4"),
        ],
        check=True,
    )


def main():
    p = ArgumentParser(description=__doc__)
    p.add_argument("control", type=Path)
    p.add_argument("candidate", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument(
        "--only",
        choices=[f"{group}/{s}" for group, shots in CLIPS.items() for s in shots],
    )
    args = p.parse_args()
    folder = args.output.resolve()
    if folder.is_relative_to(TESTS.parents[2]):
        p.error("Keep all recordings outside the repository")
    ffmpeg = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if not ffmpeg:
        p.error("Supply an H.264 capable encoder via FFMPEG")
    subprocess.run([*POLICY, ffmpeg, "-version"], stdout=subprocess.DEVNULL, check=True)
    if not args.only:
        folder.mkdir(parents=True, exist_ok=False)
        for name in ("baseline", "final", "final-raster"):
            build = args.control if name == "baseline" else args.candidate
            flags = ["--liberty-raster"] if name == "final-raster" else []
            record(build.resolve(), folder / name, "review", flags, "capture.log")
            expected = 12 if name == "baseline" else 15
            if len(list((folder / name).glob("*.jpg"))) != expected:
                raise RuntimeError(f"Expected {expected} stills under {name}")
    for group, shots in CLIPS.items():
        build = args.control if group == "control" else args.candidate
        for name in shots:
            if not args.only or args.only == f"{group}/{name}":
                movie(build.resolve(), folder / group / name, ffmpeg)
    if not args.only:
        shutil.copyfile(TESTS / "liberty_gallery.html", folder / "Review.html")


if __name__ == "__main__":
    main()
