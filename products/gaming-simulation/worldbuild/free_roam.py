"""Prepare local gameplay resources into a new directory, then publish the catalog."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import wave
import numpy as np
import shapely
from shapely.geometry import shape, LineString, box
from shapely.ops import unary_union
import trimesh
from geography import DATA, Terrain
from lane_width import section
from asset_registry import publish

PRODUCT = Path(__file__).resolve().parents[1]


def audio(directory):
    rng = np.random.default_rng(42)
    rate = 22050
    t = np.arange(rate * 4) / rate
    noise = rng.normal(0, 1, len(t))
    grain = np.convolve(noise, np.ones(11) / 11, mode="same")

    def sine(hz):
        return np.sin(2 * np.pi * hz * t)

    clips = {
        "motor": (0.42 * sine(36) + 0.20 * sine(72) + 0.10 * sine(108))
        * (0.88 + 0.12 * sine(18))
        + grain * 0.09,
        "wind": grain * 0.42,
        "rain": grain * 0.43 + noise * 0.08,
        "tire": (0.22 * sine(713) + 0.12 * sine(951)) * (0.55 + 0.35 * sine(7))
        + grain * 0.13,
        "horn": 0.29 * sine(415) + 0.27 * sine(523) + 0.09 * sine(830),
        "impact": (noise * 0.37 + 0.32 * sine(67)) * np.exp(-t * 14),
        "shift": (0.23 * sine(84) + grain * 0.26) * np.exp(-t * 26),
    }
    for key, samples in clips.items():
        if key in ("shift", "impact"):
            samples = samples[: rate // 2]
        with wave.open(str(directory / (key + ".wav")), "wb") as f:
            f.setparams((1, 2, rate, 0, "NONE", ""))
            f.writeframes((np.clip(samples, -1, 1) * 32000).astype("<i2").tobytes())


def prepare():
    start = time.monotonic()
    world = json.loads((DATA / "world.json").read_text())
    directory = Path(tempfile.mkdtemp(prefix="roam-", dir=DATA))
    terrain = Terrain()
    inventory = json.loads((DATA / "inventory.json").read_text())["features"]
    tags = {f["id"]: f["tags"] for f in inventory}
    network = json.loads((DATA / "network.json").read_text())
    lanes = json.loads((DATA / "lanes.json").read_text())["lanes"]

    def xyz(p):
        return [
            round(p[0], 3),
            round(float(terrain(*p)) - 240 + 0.17, 3),
            round(-p[1], 3),
        ]

    def speed(s):
        try:
            number = float(str(s).split()[0])
            return round(number * (0.44704 if "mph" in str(s) else 1 / 3.6), 2)
        except (ValueError, IndexError):
            return 9.0

    data = []
    for ln in lanes:
        e = network["edges"][ln["edge"]]
        control = tags.get("node/" + ln["exit"], {}).get("highway", "")
        a, b = (xyz(p) for p in ln["line"])
        data.append(
            dict(
                a=a,
                b=b,
                next=ln["successors"],
                street=tags.get(ln["source"], {}).get("name", "Local street"),
                limit=speed(e["maxspeed"]),
                width=section(tags.get(ln["source"], {}))[3],
                end=ln["exit"],
                control=control,
                edge=ln["edge"],
                ordinal=ln["ordinal"],
            )
        )
    spawn = min(
        (
            i
            for i, lane in enumerate(data)
            if lane["street"] == "South Main Street"
            and lane["b"][2] < lane["a"][2]
            and lane["ordinal"] == 0
        ),
        key=lambda i: LineString([lanes[i]["line"][0], lanes[i]["line"][1]]).distance(
            shapely.Point(-455, 207)
        ),
    )
    (directory / "roads.json").write_text(
        json.dumps(dict(lanes=data, spawn=spawn), separators=(",", ":"))
    )
    buildings = unary_union(
        [shape(f["geometry"]) for f in inventory if f["kind"] == "building"]
    )
    walk = []
    roads = []
    for key, cell in world["chunks"].items():
        scene = trimesh.load(DATA / "chunks" / (key + ".glb"))
        x, n = cell["origin"]
        for name, bucket in [("apron", walk), ("path", walk), ("asphalt", roads)]:
            if name not in scene.geometry:
                continue
            triangles = scene.geometry[name].triangles
            coords = np.stack([triangles[:, :, 0] + x, n - triangles[:, :, 2]], axis=2)
            bucket.append(shapely.union_all(shapely.polygons(coords), grid_size=0.015))
    crossings = [
        LineString([network["nodes"][e[k]] for k in ("a", "b")]).buffer(1.35)
        for e in network["edges"]
        if e["crossing"]
    ]
    pedestrian = shapely.difference(
        shapely.union_all(walk, grid_size=0.03),
        shapely.union_all(roads, grid_size=0.03),
        grid_size=0.03,
    )
    pedestrian = shapely.difference(
        shapely.union_all([pedestrian, *crossings], grid_size=0.03),
        buildings.buffer(0.25),
        grid_size=0.03,
    )
    # Keep pedestrian routes clear of decorative objects without changing the road graph.
    detail = DATA / "street-finish/cells.json"
    if detail.exists():
        obstacles = []
        for key, record in json.loads(detail.read_text()).items():
            x, n = world["chunks"][key]["origin"]
            for item in record["placements"]:
                u, _, v = item["position"]
                radius = {"bench": 1.12, "planter": 0.72}.get(item["kind"], 0.5)
                obstacles.append(
                    shapely.Point(x + u, n - v).buffer(radius, quad_segs=3)
                )
        pedestrian = shapely.difference(
            pedestrian, unary_union(obstacles), grid_size=0.03
        )
    for key, cell in world["chunks"].items():
        x, n = cell["origin"]
        # Pad tile bounds to give Recast room for erosion before cutting the tile edges.
        geometry = pedestrian.intersection(box(x - 2, n - 2, x + 162, n + 162))
        triangles = shapely.constrained_delaunay_triangles(geometry)
        faces = []
        for tri in shapely.get_parts(triangles):
            pts = list(tri.exterior.coords)[:3]
            if tri.exterior.is_ccw:
                pts.reverse()
            faces.extend(pts)
        if faces:
            arr = np.array(faces)
            vertices = np.stack(
                [
                    arr[:, 0] - x,
                    terrain(arr[:, 0], arr[:, 1]) - 240 + 0.2,
                    n - arr[:, 1],
                ],
                axis=1,
            )
            vertices.astype("<f4").tofile(directory / (key + ".faces"))
    audio(directory)
    model_command = ["node", "worldbuild/roam_models.mjs", str(directory)]
    flagship = DATA / "art/flagship.json"
    if flagship.exists():
        model_command.append(str(DATA / json.loads(flagship.read_text())["asset"]))
    subprocess.run(model_command, cwd=PRODUCT, check=True)
    publish(directory)
    engine = os.environ.get(
        "SHERPAI_GODOT", str(DATA.parent / "tools/Godot.app/Contents/MacOS/Godot")
    )
    subprocess.run(
        [
            engine,
            "--headless",
            "--path",
            "native",
            "--script",
            "res://free_roam/bake.gd",
            "--",
            str(directory),
        ],
        cwd=PRODUCT,
        check=True,
    )
    catalog = dict(
        version=1,
        directory=directory.name,
        cityPack=world.get("cityPack"),
        seconds=round(time.monotonic() - start, 2),
        navigation=sorted(p.stem for p in directory.glob("*.res")),
        sha256={
            path.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(directory.iterdir())
            if path.suffix in {".json", ".scn", ".res", ".wav"}
        },
    )
    tmp = directory / "catalog.tmp"
    tmp.write_text(json.dumps(catalog))
    tmp.replace(DATA / "free-roam.json")
    print(catalog)


if __name__ == "__main__":
    prepare()
