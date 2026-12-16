"""Pull one reference frame for each directed shot and prepare the timed script."""

from pathlib import Path
import os
import csv
import av
from PIL import Image, ImageDraw, ImageFont

cache = Path(os.environ["CACHE"])
rows = list(
    csv.reader(
        Path(__file__).with_name("shots.tsv").read_text().splitlines(), delimiter="\t"
    )
)[1:]
assert float(rows[0][0]) == 0 and float(rows[-1][1]) == 120
assert all(a[1] == b[0] for a, b in zip(rows, rows[1:]))
targets = {round((float(a) + float(b)) * 12): i for i, (a, b, *_) in enumerate(rows)}
board = Image.new("RGB", (1680, 120 + ((len(rows) + 3) // 4) * 270), "#0e141c")
draw = ImageDraw.Draw(board)


def title(x, y, line, size=18, color="#e5ecf0", weight=0):
    face = ImageFont.truetype(
        "/System/Library/Fonts/HelveticaNeue.ttc", size, index=weight
    )
    draw.text((x, y), line, font=face, fill=color, anchor="ls")


title(40, 66, "SHERP-AI    /    Intelligence for the physical world", 36, weight=1)
title(
    1260, 63, f"{len(rows)} SHOTS      /      120 SEC      /      24 FPS", 20, "#f1bb74"
)
with av.open(cache / "exports/SHERP-AI-Web.mp4") as movie:
    movie.streams.video[0].thread_type = "AUTO"
    for f, frame in enumerate(movie.decode(video=0)):
        if f not in targets:
            continue
        i = targets.pop(f)
        a, b, name, *_ = rows[i]
        x, y = 40 + (i % 4) * 404, 106 + (i // 4) * 270
        board.paste(
            frame.to_image().resize((384, 216), Image.Resampling.LANCZOS), (x, y)
        )
        title(x, y + 244, f"{i+1:02}", 18, "#f1bb74", 1)
        title(x + 35, y + 244, name, 18)
        title(x + 261, y + 244, f"{a} – {b} s", 16, "#98cbd5")
assert not targets
board.save(cache / "storyboard.jpg", quality=94, subsampling=0)
lines = [
    "# Intelligence for the physical world",
    "",
    "Homepage edition · English · Synthesized locally with a blend of four Kokoro voices",
    "",
    "| Start | Narration |",
    "| --- | --- |",
]
for block in (cache / "exports/SHERP-AI.srt").read_text().strip().split("\n\n"):
    _, time, *words = block.splitlines()
    lines.append(f"| {time[3:12].replace(',', '.')} | {' '.join(words)} |")
(cache / "NARRATION.md").write_text("\n".join(lines) + "\n")
