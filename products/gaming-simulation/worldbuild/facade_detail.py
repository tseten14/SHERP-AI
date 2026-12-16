"""Bake non-colliding masonry, mullions and shop joinery from the actual façade UVs.

Run after build.py. Coordinates stay in the chunk's local frame. The original
unwelded GLBs preserve each clipped quad and the 12 cm recesses made by
street_surfaces.upper_wall. A second fit from footprints would break at seams.
"""

import hashlib
import json
import math
import os
from collections import Counter
from pathlib import Path

import numpy as np
from shapely import STRtree
from shapely.geometry import Point, shape
import trimesh

from geography import DATA, digest

SHOPS = {"storefront", "bank", "cafe"}
STYLES = SHOPS | {"cream", "red", "office"}
# Upper openings in the artwork, in original left-to-right UV coordinates.
OPENINGS = {
    "red": ((0.067, 0.268), (0.396, 0.606), (0.730, 0.935)),
    "cream": ((0.076, 0.207), (0.434, 0.565), (0.793, 0.924)),
}
STONE = ("cabba4", "b7ac9a", "aa9783", "d5c8af")
SASH = ("423631", "3a4143", "51433d", "3a302d")
# A small offset keeps the back of a projecting detail inside the wall.
EMBED = 0.012
MAX_BOXES = 42000


def street_index(features):
    streets = []
    buildings = []
    for feature in features:
        if feature["kind"] == "building":
            buildings.append(shape(feature["geometry"]))
        elif feature["kind"] == "road" and feature["tags"].get("highway") not in {
            "motorway",
            "motorway_link",
            "steps",
            "construction",
            "service",
        }:
            streets.append(shape(feature["geometry"]))
    return STRtree(streets), STRtree(buildings)


def panels(mesh):
    """Yield complete UV repeats or the inset window plane, never reveal faces."""
    count = len(mesh.vertices) // 4
    pattern = 4 * np.arange(count)[:, None] + [0, 1, 2, 0, 2, 3]
    if not np.array_equal(mesh.faces.reshape(-1, 6), pattern):
        raise ValueError("Use the original quad mesh in chunks/, before optimization.")
    uv = mesh.visual.uv.reshape(-1, 4, 2)
    vertices = mesh.vertices.reshape(-1, 4, 3)
    for points, coords in zip(vertices, uv):
        u0, v0 = coords[0]
        u1, v1 = coords[2]
        # Floor boundaries are integral. Reveals have a deliberately tiny UV
        # increment; only the recessed pane spans .115 through .846.
        inset = abs((v1 - v0) - 0.731) < 0.0001
        if not inset and (abs(v0) > 0.0001 or v1 < 0.999):
            continue
        if u1 - u0 < 0.04 or points[2, 1] - points[0, 1] < 1:
            continue
        x, y, z = points[0]
        dx, _, dz = points[1] - points[0]
        span = math.hypot(dx, dz)
        width = span / (u1 - u0)
        height = (points[2, 1] - y) / (v1 - v0)
        if not (3 <= width <= 11 and 2 <= height <= 5.5):
            continue
        yaw = math.atan2(-dz, dx)
        ux, uz = dx / span, dz / span
        for bay in range(math.floor(u0), math.ceil(u1)):
            left, right = max(0, u0 - bay), min(1, u1 - bay)
            # Retain partial cells at chunk boundaries; never extend a model
            # into the adjacent cell to complete a split opening.
            start = (bay - u0) * width
            depth = 0.12 if inset else 0
            for level in range(round(v0), min(round(v1), 4 if inset else 3)):
                yield (
                    x + ux * start - uz * depth,
                    y + height * (level - v0),
                    z + uz * start + ux * depth,
                    yaw,
                    width,
                    height,
                    left,
                    right,
                    inset,
                    level,
                )


def relief(style, panel, origin, streets, buildings):
    x, y, z, yaw, w, h, left, right, inset, level = panel
    ux, uz = math.cos(yaw), -math.sin(yaw)
    middle = 0.5 * (left + right) * w
    probe = Point(
        origin[0] + x + ux * middle - uz * 0.55,
        origin[1] - z - uz * middle - ux * 0.55,
    )
    if buildings.query(probe, predicate="intersects").size:
        return []
    if style not in SHOPS:
        # Place relief on the public side, including side walls at a corner.
        # Skip internal courtyards, blank backs and walls facing away.
        walk = streets.query(probe, predicate="dwithin", distance=11)
        if not walk.size:
            return []
        towards = Point(probe.x - uz * 2, probe.y - ux * 2)
        if not any(
            streets.geometries[i].distance(towards)
            < streets.geometries[i].distance(probe) + 0.5
            or streets.geometries[i].distance(probe) < 2
            for i in walk
        ):
            return []
    # The façade's plane, unlike an array index, is stable across floors,
    # adjacent cells and reruns of the packer.
    plane = (origin[0] + x) * (-uz) + (z - origin[1]) * ux
    seed = int.from_bytes(
        hashlib.blake2b(f"{plane:.1f}/{yaw:.2f}".encode(), digest_size=2).digest()
    )
    stone = STONE[seed % len(STONE)]
    sash = SASH[(seed // 7) % len(SASH)]
    parts = []

    def part(u, v, width, height, depth, color, reveal=0):
        # Width and height are in metres. UVs use the bottom left as origin.
        a = max(0.0, left * w, u * w - width / 2)
        b = min(w, right * w, u * w + width / 2)
        if b - a < 0.017 or v * h - height / 2 < 0 or v * h + height / 2 > h:
            return
        along, out = (a + b) * 0.5, reveal + depth * 0.5 - EMBED
        coords = (x + ux * along - uz * out, y + v * h, z + uz * along + ux * out)
        parts.append(
            [
                *(round(float(n), 4) for n in coords),
                round(yaw, 6),
                round(float(b - a), 4),
                round(float(height), 4),
                depth,
                color,
            ]
        )

    if style in SHOPS:
        # Positions are registered to the three distinct local storefront
        # textures. Stay below the existing canopies and mapped shop signs.
        frame, bars, transom, base, handle = {
            "storefront": (
                "333b39",
                (0.028, 0.286, 0.517, 0.753, 0.969),
                0.815,
                0.25,
                0.794,
            ),
            "cafe": (
                "93592f",
                (0.028, 0.214, 0.393, 0.61, 0.783, 0.970),
                0.65,
                0.21,
                0.493,
            ),
            "bank": ("655240", (0.098, 0.296, 0.496, 0.69), 0.617, 0.22, 0.792),
        }[style]
        for i, u in enumerate(bars):
            outer = i in (0, len(bars) - 1)
            size = 0.155 if outer else 0.055
            part(u, 0.484, size, 0.585 * h, 0.093 if outer else 0.066, frame)
            if outer:
                part(u, 0.756, size + 0.064, 0.075, 0.126, frame)
                part(u, 0.221, size + 0.052, 0.115, 0.122, frame)
        edge = 0.72 if style != "cafe" else 0.94
        part((0.055 + edge) / 2, transom, (edge - 0.055) * w, 0.052, 0.068, frame)
        for a, b in (
            [(0.052, 0.38), (0.62, 0.943)] if style == "cafe" else [(0.067, 0.715)]
        ):
            part((a + b) / 2, base, (b - a) * w, 0.086, 0.118, frame)
        part(handle, 0.405, 0.03, 0.39, 0.113, "b89a64")
        if style == "cafe":
            part(0.509, 0.405, 0.03, 0.39, 0.113, "b89a64")
    elif style == "office":
        for u in (0.009, 0.333, 0.666, 0.991):
            part(u, 0.5, 0.053, 0.997 * h, 0.09, "665548")
        for v in (0.206, 0.795):
            part(0.5, v, w, 0.046, 0.107, "55473b")
    else:
        for a, b in OPENINGS[style]:
            u = (a + b) * 0.5
            if not (left <= u <= right):
                continue
            size = (b - a) * w
            # Seat the sill inside the recess so no gap opens at oblique angles.
            reveal = -0.12 if inset else 0
            part(u, 0.146, size + 0.20, 0.037 * h, 0.18 - reveal, stone, reveal)
            if inset or (level == 0 and seed % 3 == 0):
                part(u, 0.121, size + 0.09, 0.016 * h, 0.10 - reveal, stone, reveal)
            if style == "red":
                part(u, 0.846, size + 0.16, 0.07 * h, 0.104, stone)
                if seed % 3 == 0 and (inset or level == 0):
                    part(u, 0.889, size + 0.23, 0.024 * h, 0.145, stone)
            else:
                part(u, 0.845, 0.145, 0.055 * h, 0.088, stone)
            if inset or level == 0:
                part(
                    u,
                    0.418 if style == "red" else 0.484,
                    size * 0.83,
                    0.035,
                    0.050,
                    sash,
                    reveal,
                )
        if not inset and style == "cream" and right - left > 0.4 and seed % 2 == 0:
            for u in (0.314, 0.686):
                part(u, 0.505, 0.043 * w, 0.725 * h, 0.070, stone)
                for v in (0.143, 0.888):
                    part(u, v, 0.065 * w, 0.045 * h, 0.112, stone)
    return parts


def prepare(data: Path = DATA):
    manifest = json.loads((data / "world-build.json").read_text())
    features = json.loads((data / "inventory.json").read_text())["features"]
    streets, buildings = street_index(features)
    main_x, _, main_z = json.loads((data / "landmarks.json").read_text())[0]["position"]
    chunks, stats, candidates = {}, Counter(), []
    for key, item in sorted(manifest["chunks"].items()):
        source = data / "chunks" / item["file"]
        if digest(source) != item["sha256"]:
            raise ValueError(f"Source changed after city build: {key}")
        scene = trimesh.load_scene(source, process=False)
        ox, oy = item["origin"]
        for name in sorted(STYLES.intersection(scene.geometry)):
            for panel in panels(scene.geometry[name]):
                # Keep mapped storefronts citywide. Prioritize the inset
                # masonry and then complete upper bays near Main and Liberty.
                x, _, z, _, _, _, _, _, inset, _ = panel
                distance = math.hypot(ox + x - main_x, z - oy - main_z)
                priority = 0 if name in SHOPS else 1 if inset else 2
                if priority == 2 and distance > 320:
                    continue
                parts = relief(name, panel, item["origin"], streets, buildings)
                if parts:
                    candidates.append((priority, distance, key, name, parts))
        chunks[key] = {"boxes": [], "sha256": item["sha256"]}
    count = 0
    for _, _, key, name, parts in sorted(candidates):
        if count + len(parts) > MAX_BOXES:
            break
        chunks[key]["boxes"].extend(parts)
        stats[name] += len(parts)
        count += len(parts)
    if not sum(stats.values()):
        raise ValueError("No eligible panels in the prepared city")
    target = data / "facade-detail.json"
    temp = data / f".facade-detail-{os.getpid()}.json"
    temp.write_text(json.dumps(chunks, separators=(",", ":"), allow_nan=False))
    temp.replace(target)
    print(
        f"Wrote {sum(stats.values())} façade details in {len(chunks)} cells",
        dict(stats),
    )


if __name__ == "__main__":
    prepare()
