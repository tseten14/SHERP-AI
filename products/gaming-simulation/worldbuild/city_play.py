"""Stage city driving assets, then publish the catalog after external navigation baking.

Set SHERPAI_GAME_DATA to the full-city profile. Run --pilot <original ann-arbor>
--prepare, bake navigation into the directory in city-build/roam-path.txt, then
repeat with --publish. The pilot and existing gameplay catalogs stay untouched
during preparation.
"""

import argparse
import json
from pathlib import Path
import re
import shutil
import tempfile
import time

import numpy as np
from shapely import LineString, Point, box

from city_rasters import CityTerrain
from geography import CLIP, DATA, digest
from lane_width import section

BUILD = DATA / "city-build"
TARGET = BUILD / "roam-path.txt"
KEY = re.compile(r"-?\d+_-?\d+")
ROAM = re.compile(r"roam-[a-zA-Z0-9_-]+")


def read(path):
    return json.loads(path.read_text())


def save(path, data):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as f:
        f.write(
            data
            if isinstance(data, str)
            else json.dumps(data, separators=(",", ":"), allow_nan=False)
        )
    Path(f.name).replace(path)


def save_roads(path, gameplay):
    # Keep a valid JSON document while allowing streets.gd to parse one lane at a time.
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as f:
        f.write('{"spawn":%d,"lanes":[\n' % gameplay["spawn"])
        for index, lane in enumerate(gameplay["lanes"]):
            if index:
                f.write(",\n")
            f.write(json.dumps(lane, separators=(",", ":"), allow_nan=False))
        f.write("\n]}\n")
    Path(f.name).replace(path)


def interior(key):
    if not KEY.fullmatch(key):
        raise ValueError("Invalid navigation key")
    ix, iy = map(int, key.split("_"))
    return CLIP.covers(box(ix * 160, iy * 160, ix * 160 + 160, iy * 160 + 160))


def speed(raw):
    try:
        value = float(str(raw).split()[0])
        return round(value * (0.44704 if "mph" in str(raw) else 1 / 3.6), 2)
    except (ValueError, IndexError):
        return 9.0


def roads(network):
    tags = {
        f["id"]: f["tags"]
        for f in read(DATA / "inventory.json")["features"]
        if f["kind"] in ("point", "road")
    }
    lanes = read(DATA / "lanes.json")["lanes"]
    east, north = np.asarray([lane["line"] for lane in lanes]).reshape(-1, 2).T
    heights = CityTerrain()(east, north) - 240 + 0.17
    xyz = np.column_stack([east, heights, -north]).round(3).reshape(-1, 2, 3).tolist()
    data = []
    for lane, (a, b) in zip(lanes, xyz, strict=True):
        edge = network["edges"][lane["edge"]]
        if edge["source"] != lane["source"] or edge["mode"] != "motor":
            raise ValueError("Lane and network versions differ")
        source = tags[lane["source"]]
        data.append(
            dict(
                a=a,
                b=b,
                next=lane["successors"],
                street=source.get("name", "Local street"),
                limit=speed(edge["maxspeed"]),
                width=section(source)[3],
                end=lane["exit"],
                control=tags.get("node/" + lane["exit"], {}).get("highway", ""),
                edge=lane["edge"],
                ordinal=lane["ordinal"],
            )
        )
    intersection = Point(-455, 207)
    spawn = min(
        (
            i
            for i, lane in enumerate(data)
            if lane["street"] == "South Main Street"
            and lane["b"][2] < lane["a"][2]
            and lane["ordinal"] == 0
        ),
        key=lambda i: LineString(lanes[i]["line"]).distance(intersection),
    )
    return dict(lanes=data, spawn=spawn)


def prepare(pilot, catalog):
    BUILD.mkdir(exist_ok=True)
    directory = Path(tempfile.mkdtemp(dir=DATA, prefix="roam-")).resolve()
    save(TARGET, str(directory))
    print("Navigation target", directory, flush=True)
    for name, checksum in catalog["sha256"].items():
        if Path(name).suffix == ".res":
            if not interior(Path(name).stem):
                continue
        elif Path(name).suffix not in {".wav", ".scn"}:
            continue
        if Path(name).name != name:
            raise ValueError("Invalid pilot resource")
        asset = pilot / catalog["directory"] / name
        if digest(asset) != checksum:
            raise ValueError(f"Damaged pilot resource {name}")
        shutil.copyfile(asset, directory / name)

    source = DATA / "network.json"
    full = DATA / "network-full.json"
    network = read(source)
    if "chunks" in network:
        save(full, network)
    else:
        network = read(full)
    gameplay = roads(network)
    save_roads(directory / "roads.json", gameplay)
    # people.gd only reads crossing segments. Keep the complete graph for rebakes.
    edges = [
        dict(a=e["a"], b=e["b"], crossing=True)
        for e in network["edges"]
        if e["crossing"]
    ]
    nodes = {e[k]: network["nodes"][e[k]] for e in edges for k in ("a", "b")}
    if not nodes:
        raise ValueError("Missing pedestrian crossings")
    save(source, dict(nodes=nodes, edges=edges))
    print(
        len(gameplay["lanes"]),
        "lanes, spawn",
        gameplay["spawn"],
        len(edges),
        "crossings",
    )


def publish(catalog):
    directory = Path(TARGET.read_text().strip()).resolve()
    if directory.parent != DATA.resolve() or not ROAM.fullmatch(directory.name):
        raise ValueError("Invalid prepared gameplay path")
    world = read(DATA / "world.json")
    pack = world["cityPack"]
    if (
        not re.fullmatch(r"city-[0-9a-f]{64}\.pck", pack)
        or not (DATA / "native" / pack).is_file()
    ):
        raise ValueError("City pack is incomplete")
    keys = sorted(p.stem for p in directory.glob("*.res"))
    if not keys or any(not KEY.fullmatch(k) or k not in world["chunks"] for k in keys):
        raise ValueError("Navigation does not match current city cells")
    if any(interior(k) and k not in keys for k in catalog["navigation"]):
        raise ValueError("Missing interior navigation from pilot")
    files = {name for name in catalog["sha256"] if not name.endswith(".res")}
    files.update(key + ".res" for key in keys)
    hashes = {}
    for name in sorted(files):
        path = directory / name
        if Path(name).name != name or path.is_symlink() or not path.stat().st_size:
            raise ValueError("Invalid gameplay resource")
        hashes[name] = digest(path)
        if name.endswith((".scn", ".wav")) and hashes[name] != catalog["sha256"][name]:
            raise ValueError("Pilot gameplay asset changed")
    result = dict(
        version=1,
        directory=directory.name,
        cityPack=pack,
        seconds=round(time.time() - TARGET.stat().st_mtime, 2),
        navigation=keys,
        sha256=hashes,
    )
    save(DATA / "free-roam.json", result)
    print("Published", len(keys), "navigation cells,", len(files), "files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pilot", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--prepare", action="store_true")
    mode.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    original = read(args.pilot / "free-roam.json")
    if (
        args.pilot.resolve() == DATA.resolve()
        or not (DATA / "raw/boundary.geojson").is_file()
    ):
        parser.error("Set SHERPAI_GAME_DATA to a separate full-city profile")
    if not ROAM.fullmatch(original["directory"]):
        parser.error("Invalid pilot catalog")
    if args.prepare:
        prepare(args.pilot, original)
    else:
        publish(original)
