"""Prepare an original, short loop and the synthetic local track before play."""
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import wave

root = Path(os.environ.get("SHERPAI_GAME_DATA", Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"))
fixture = root / "fixture-v1"
fixture.mkdir(parents=True, exist_ok=True)
with wave.open(str(fixture / "engine.wav"), "wb") as out:
    out.setparams((1, 2, 22050, 22050, "NONE", "uncompressed"))
    out.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(i * 2 * math.pi * 55 / 22050))) for i in range(22050)))
engine = os.environ.get("SHERPAI_GODOT", root / "tools/Godot.app/Contents/MacOS/Godot")
project = Path(__file__).resolve().parents[1] / "native"
subprocess.run([engine, "--resolution", "320x180", "--path", project, "--script", "res://world/prepare.gd"], check=True)

# Publish the catalog only after every packed scene is ready.
chunks = []
for index in range(12):
    east, north = 500000, 4600000 + 32 * index
    name = f"chunks/17N_{east}_{north}.scn"
    chunks.append(dict(file=name, center_m=[east,north], bounds_m=[east-32,north-16,east+32,north+16], bytes=(fixture/name).stat().st_size))
catalog = dict(version=1, crs="EPSG:32617", synthetic=True, origin_m=[500000,4600000], chunk_size_m=[64,32], chunks=chunks)
staging = fixture / f"catalog-{os.getpid()}.tmp"
staging.write_text(json.dumps(catalog,indent=2)+"\n")
staging.replace(fixture/"catalog.json")
