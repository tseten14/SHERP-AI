"""Review strips from the encoded, presentation-ordered movie."""

import sys
import os
import av
from pathlib import Path
from PIL import Image, ImageDraw

c = Path(os.environ["CACHE"])
name = sys.argv[1]
with av.open(c / f"exports/SHERP-AI-{name}.mp4") as movie:
    movie.streams.video[0].thread_type = "AUTO"
    for i, frame in enumerate(movie.decode(video=0)):
        if i % 24 != 12:
            continue
        s = i // 24
        if s % 20 == 0:
            w, h, cols = (216, 384, 5) if name == "15s" else (352, 198, 4)
            img = Image.new("RGB", (w * cols, h * (4 if cols == 5 else 5)))
        small = frame.to_image().resize((w, h))
        ImageDraw.Draw(small).text(
            (5, 4), str(s), fill="gold", stroke_width=1, stroke_fill="black"
        )
        img.paste(small, (s % cols * w, (s % 20) // cols * h))
        if s % 20 == 19:
            img.save(c / f"{name}{s//20}.jpg", quality=91)
    img.save(c / f"{name}{s//20}.jpg", quality=91)
