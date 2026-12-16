"""Create a paired street-view contact sheet and record geographic QA statistics."""

import json
from PIL import Image, ImageDraw
from geography import DATA


def make():
    views = json.loads((DATA / "views.json").read_text())
    wanted = [("views-before", "Initial bake"), ("views", "Current native scene")]
    if not (DATA / "views-before").exists():
        wanted = wanted[1:]
    width, height = 400, 225
    sheet = Image.new(
        "RGB", (width * len(wanted), len(views) * (height + 30) + 24), "#191c1d"
    )
    painter = ImageDraw.Draw(sheet)
    for j, (folder, label) in enumerate(wanted):
        painter.text((j * width + 8, 6), label, fill="white")
        for i, v in enumerate(views):
            y = 24 + i * (height + 30)
            painter.text((j * width + 8, y + 6), v["name"], fill="white")
            frame = Image.open(DATA / folder / f"{i:02}.png").convert("RGB")
            sheet.paste(
                frame.resize((width, height), Image.Resampling.LANCZOS),
                (j * width, y + 27),
            )
    sheet.save(DATA / "views/street-comparison.jpg", quality=87)


def street_comparison():
    before = DATA / "art/street-pass/before"
    if not before.is_dir():
        return
    labels = ("Main Street at Liberty", "Angell Hall", "Burton Memorial Tower")
    width, height = 640, 360
    sheet = Image.new("RGB", (width * 2, 32 + (height + 28) * len(labels)), "#151b21")
    draw = ImageDraw.Draw(sheet)
    draw.text((12, 8), "Before street art pass", fill="white")
    draw.text((width + 12, 8), "After street art pass", fill="white")
    for i, label in enumerate(labels):
        top = 32 + i * (height + 28)
        draw.text((12, top + 5), label, fill="white")
        for col, directory in enumerate((before, DATA / "views")):
            with Image.open(directory / f"landmark-{i:02}.png") as frame:
                sheet.paste(
                    frame.convert("RGB").resize(
                        (width, height), Image.Resampling.LANCZOS
                    ),
                    (col * width, top + 28),
                )
    sheet.save(before.parent / "landmarks-before-after.jpg", quality=92)


if __name__ == "__main__":
    make()
    street_comparison()
