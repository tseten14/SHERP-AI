from pathlib import Path
import sys
import os

sys.path.insert(0, os.environ["GEOVIDEO"])
from worker import run
from media import inspect

folder = Path(os.environ["CACHE"]) / "geo"
run(
    folder,
    dict(
        metadata=inspect(folder / "source"),
        video_id="ann-arbor",
        job_id="preview",
        options=dict(confidence=0.2, faces=False, vehicles=False),
    ),
)
