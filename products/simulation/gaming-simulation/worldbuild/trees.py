"""Index tree instances by metre grid, giving the city inventory precedence near duplicate OSM points."""

from collections import defaultdict
import hashlib
import json
import math
from geography import DATA, Terrain


def prepare():
    ground = Terrain()
    fs = json.loads((DATA / "inventory.json").read_text())["features"]
    candidates = [
        f
        for f in fs
        if f["geometry"]["type"] == "Point"
        and (f["kind"] == "tree" or f["tags"].get("natural") == "tree")
    ]
    candidates.sort(key=lambda f: (f["kind"] != "tree", f["id"]))
    seen = defaultdict(list)
    trees = defaultdict(list)
    for f in candidates:
        x, y = f["geometry"]["coordinates"]
        col, row = math.floor(x), math.floor(y)
        if any(
            math.hypot(x - a, y - b) < 0.85
            for i in (-1, 0, 1)
            for j in (-1, 0, 1)
            for a, b in seen[col + i, row + j]
        ):
            continue
        seen[col, row].append((x, y))
        ix, iy = math.floor(x / 160), math.floor(y / 160)
        seed = int(hashlib.sha256(f["id"].encode()).hexdigest()[:6], 16)
        radius = 1.8 + seed % 21 / 10
        trees[f"{ix}_{iy}"].append(
            [
                x - ix * 160,
                float(ground(x, y)) - 240,
                -y + iy * 160,
                radius,
                math.radians(seed % 360),
            ]
        )
    (DATA / "trees.json").write_text(json.dumps(trees, separators=(",", ":")))
    print(sum(map(len, trees.values())), "instanced trees")


if __name__ == "__main__":
    prepare()
