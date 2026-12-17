"""Replace only the three pedestrian scene slots in a cloned, uninstalled city.

Set SHERPAI_GAME_DATA to the staging profile. After publishing, run again with
--verify-against /path/to/original/ann-arbor for a read-only comparison.
"""

import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from package_city import checksum, validate_catalog  # noqa: E402


SCENES = ("walker.scn", "hiker.scn", "pedestrian.scn")
ACTORS = {
    "walker": "dog-walker",
    "hiker": "hiker",
    "pedestrian": "casual-walker",
    "worker": "road-worker",
    "cyclist": "cyclist",
}
CREDITS = "credits/mobility-sources.json"


def local(path):
    if not path.is_file() or path.resolve() != path or not path.stat().st_size:
        raise ValueError(f"Missing, empty or linked input: {path}")
    return path


def read(path):
    return json.loads(local(path).read_text())


def checked_catalog(city):
    game = read(city / "free-roam.json")
    validate_catalog(read(city / "world.json"), game)
    pack = game["cityPack"]
    if checksum(local(city / "native" / pack)) != pack[5:-4]:
        raise ValueError("City pack checksum mismatch")
    for name, sha in game["sha256"].items():
        if checksum(local(city / game["directory"] / name)) != sha:
            raise ValueError(f"Gameplay checksum mismatch: {name}")
    return game


def sources(people):
    entries = read(people / "sources.json")
    if entries.keys() != ACTORS.keys():
        raise ValueError("Expected five pedestrian credits")
    for name, slug in ACTORS.items():
        item = entries[name]
        if (
            item["model"] != slug
            or item["url"] != f"https://tevy.dev/models/{slug}/v1/lod0.glb"
            or item["license"] != "CC0-1.0"
            or item["rigged"] is not True
            or item["sha256"] != checksum(local(people / "src" / (slug + ".glb")))
        ):
            raise ValueError(f"Invalid pedestrian credit: {name}")
    return entries


def publish(profile):
    marker = profile / ".installed"
    if marker.exists() or marker.is_symlink():
        raise ValueError("Refusing to change an installed profile")
    city, people = profile / "ann-arbor", profile / "people"
    game = checked_catalog(city)
    credits = read(city / CREDITS)
    credits.update(sources(people))
    # Preflight all five replacements before changing any city file. Renames
    # also preserve the original bytes if a staging copy used hard links.
    with tempfile.TemporaryDirectory(dir=city) as tmp:
        pending = Path(tmp)
        for name in SCENES:
            target = pending / name
            shutil.copyfile(local(people / "staged" / name), target)
            with target.open("rb") as f:
                if f.read(4) not in (b"RSCC", b"RSRC"):
                    raise ValueError(f"Invalid Godot scene: {name}")
            game["sha256"][name] = checksum(target, check_paths=True)
        (pending / "credits.json").write_text(json.dumps(credits, indent=2) + "\n")
        (pending / "game.json").write_text(json.dumps(game, separators=(",", ":")))
        for name in SCENES:
            (pending / name).replace(city / game["directory"] / name)
        (pending / "credits.json").replace(city / CREDITS)
        (pending / "game.json").replace(city / "free-roam.json")
    print("Published five actors in three scenes to", city)


def verify(profile, prior):
    city, people = profile / "ann-arbor", profile / "people"
    if prior == city:
        raise ValueError("Supply an independent prior ann-arbor directory")
    expected, game = checked_catalog(prior), checked_catalog(city)
    for name in SCENES:
        sha = checksum(local(people / "staged" / name), check_paths=True)
        if expected["sha256"][name] == sha:
            raise ValueError(f"Pedestrian scene was not upgraded: {name}")
        expected["sha256"][name] = sha
    if expected != game:
        raise ValueError("Unexpected Free Roam catalog changes")
    if read(city / CREDITS) != read(prior / CREDITS) | sources(people):
        raise ValueError("Unexpected mobility credits")
    # The content-addressed PCK above covers both LODs. Compare the geographic
    # inputs and gameplay sidecars that live outside that pack as well.
    for name in (
        "world.json inventory.json network.json network-full.json lanes.json "
        "route.json furniture.json landmarks.json views.json street-review.json "
        "raw/boundary.geojson raw/city-rasters/manifest.json city-build/cells.json"
    ).split():
        if checksum(local(prior / name)) != checksum(local(city / name)):
            raise ValueError(f"Geography changed: {name}")
    print(f"Verified city and {len(game['sha256'])} files, only {SCENES} changed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-against", type=Path)
    args = parser.parse_args()
    root = Path(os.environ.get("SHERPAI_GAME_DATA", ""))
    if not root.is_absolute():
        parser.error("Set SHERPAI_GAME_DATA to an absolute staging profile path")
    root = root.resolve(strict=True)
    if args.verify_against:
        verify(root, args.verify_against.resolve(strict=True))
    else:
        publish(root)
