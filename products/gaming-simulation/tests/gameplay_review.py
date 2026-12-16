"""Build a comparison sheet and a real-time movie from native audit captures."""

from pathlib import Path
import argparse
import json
import math
import os
import subprocess
from PIL import Image, ImageDraw


def review(before, after, images_only=False, *, both_movies=False):
    images = sorted(before.glob("[0-9][0-9]-*.jpg"))
    if len(images) != 12 or [p.name for p in images] != sorted(
        p.name for p in after.glob("[0-9][0-9]-*.jpg")
    ):
        raise ValueError("Twelve matching native views are required")
    folder = after / "review"
    folder.mkdir(exist_ok=True)
    for start in (0, 6):
        page = Image.new("RGB", (1112, 6 * 334 + 32), "#151e22")
        draw = ImageDraw.Draw(page)
        draw.text((10, 8), "Before", fill="white")
        draw.text((560, 8), "After", fill="white")
        for i, old in enumerate(images[start : start + 6]):
            pair = (old, after / old.name)
            for col, f in enumerate(pair):
                x, y = 8 + col * 552, 32 + i * 334
                with Image.open(f) as im:
                    im.thumbnail((544, 306), Image.Resampling.LANCZOS)
                    page.paste(im, (x, y))
                draw.text((x, y + 310), f.stem[3:], fill="white")
        page.save(folder / f"comparison-{start//6+1}.jpg", quality=91)
    if images_only:
        return
    if both_movies:
        movie(before)
    movie(after)


def movie(capture):
    """Encode only captured gameplay frames, using the native timestamp sequence."""
    times = json.loads((capture / "frame-times.json").read_text())
    frames = capture / "frames"
    folder = capture / "review"
    folder.mkdir(exist_ok=True)
    if (
        not times
        or any(not math.isfinite(t) or t < 0 for t in times)
        or any(a >= b for a, b in zip(times, times[1:]))
        or not (capture / "drive.wav").is_file()
        or any(not (frames / f"{i:04}.jpg").is_file() for i in range(len(times)))
    ):
        raise ValueError(
            f"Incomplete or mistimed native movie capture in {capture.name}"
        )
    with (frames / "duration.ffconcat").open("w") as f:
        f.write("ffconcat version 1.0\n")
        for i, t in enumerate(times):
            delay = times[i + 1] - t if i + 1 < len(times) else 1 / 24
            f.write(f"file '{i:04}.jpg'\nduration {delay:.6f}\n")
        f.write(f"file '{len(times)-1:04}.jpg'\n")
    subprocess.run(
        [
            os.environ.get("FFMPEG", "ffmpeg"),
            "-v",
            "error",
            "-y",
            "-f",
            "concat",
            "-safe",
            "1",
            "-i",
            str(frames / "duration.ffconcat"),
            "-i",
            str(capture / "drive.wav"),
            "-c:v",
            "libx264",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            "-shortest",
            str(folder / "main-street-drive.mp4"),
        ],
        check=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--images-only", action="store_true")
    parser.add_argument(
        "--both-movies", action="store_true", help="Encode both native recordings"
    )
    args = parser.parse_args()
    review(args.before, args.after, args.images_only, both_movies=args.both_movies)
