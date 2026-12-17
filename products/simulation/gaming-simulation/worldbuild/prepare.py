"""Bake the Ann Arbor world from staged local assets and the cached OSM extract."""

import os
import subprocess
import sys
from pathlib import Path
from geography import DATA, normalize
from build import build
from network import build as roads
from landmarks import prepare as landmarks
from lanes import prepare as lanes
from views import prepare as cameras
from road_detail import prepare as road_detail
from terrain import run as elevation
from traverse import route
from trees import prepare as trees
from street_review import prepare as street_review
from shops import prepare as shops
from furniture import prepare as furniture
from frontages import prepare as frontages
from provenance import record
from asset_registry import publish
from facade_detail import prepare as facade_detail
from street_finish import prepare as street_finish
from free_roam import prepare as prepare_free_roam


def main():
    module = Path(__file__).resolve().parent
    product = module.parent
    base = DATA.parent
    engine = os.environ.get(
        "SHERPAI_GODOT", str(base / "tools/Godot.app/Contents/MacOS/Godot")
    )
    env = {
        **os.environ,
        "SHERPAI_GAME_DATA": str(base),
        "SHERPAI_WORLD_PYTHON": sys.executable,
    }

    def run(args):
        subprocess.run(args, check=True, cwd=product, env=env)

    normalize()
    roads()
    lanes()
    cameras()
    landmarks()
    route()
    elevation()
    run(
        [
            engine,
            "--path",
            str(base / "tools/terrain-authoring"),
            "--script",
            str(module / "terrain_regions.gd"),
        ]
    )
    furniture()
    shops()
    street_review()
    frontages()
    trees()
    run(["node", "worldbuild/tree_lod.mjs"])
    run(["node", "worldbuild/tree_lod.mjs", "--medium"])
    run(["node", "worldbuild/parked_cars.mjs"])
    build()
    road_detail()
    facade_detail()
    street_finish()
    run(["node", "worldbuild/optimize.mjs"])
    record()
    publish()
    run([engine, "--path", "native", "--script", "res://ann_arbor/pack.gd"])
    run(
        [
            engine,
            "--headless",
            "--path",
            "native",
            "--script",
            "res://ann_arbor/validate.gd",
        ]
    )
    prepare_free_roam()
    run(
        [
            "/usr/bin/sandbox-exec",
            "-f",
            "tests/offline.sb",
            sys.executable,
            "tests/offline.py",
            "--city",
        ]
    )
    run(
        [
            engine,
            "--path",
            "native",
            "res://ann_arbor/world.tscn",
            "--",
            "--landmark-qa",
        ]
    )
    run([sys.executable, "worldbuild/test_world.py", "-v"])
    run([sys.executable, "worldbuild/review.py"])


if __name__ == "__main__":
    main()
