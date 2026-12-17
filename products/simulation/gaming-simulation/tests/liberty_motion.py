"""Blender lab only. Read CMU subject 16 (120 Hz ASF/AMC) into 30 Hz marker tracks.

The data used in this project was obtained from mocap.cs.cmu.edu.
The database was created with funding from NSF EIA-0196217.
Run with --background --factory-startup --disable-autoexec --python-exit-code 1
--python tests/liberty_motion.py -- <private directory containing the four inputs>.
"""

from hashlib import sha256
import json
from math import radians
from pathlib import Path
import sys

import bpy
from mathutils import Euler, Vector

BASE = Path(sys.argv[-1]).resolve()
CHECKS = {
    "16.asf": "2323f876564610f84bfbec9b90b8ebffb57515673b7f4a45b0fb0849af465bdb",
    "16_15.amc": "0873a7753a04c34de2a94dc768b61ef4ed8395f0bd351c2019864b16883b0f89",
    "16_27.amc": "2b4a3a04722e47ad4a95ec43cbf35df2fcd372ba8ba54429cc8908191bcec129",
    "16_33.amc": "03644f38e30d839a005334a6358f97093da05a65da53a73a51bd8136c5cd63ea",
}
METRES = 0.0254 / 0.45
for filename, digest in CHECKS.items():
    if sha256((BASE / filename).read_bytes()).hexdigest() != digest:
        raise ValueError(filename)


def rotation(values):
    return Euler([radians(float(x)) for x in values], "XYZ").to_matrix()


def parse_skeleton():
    geometry, tree = (BASE / "16.asf").read_text().split(":hierarchy")
    bones = {}
    for block in geometry.split(":bonedata")[1].split("begin")[1:]:
        rows = [row.split() for row in block.splitlines() if row.strip()]
        attrs = {row[0]: row[1:] for row in rows}
        axis = rotation(attrs["axis"][:3])
        offset = Vector(map(float, attrs["direction"])) * float(attrs["length"][0])
        bones[attrs["name"][0]] = (axis, offset, attrs.get("dof", []))
    parents = {}
    for row in tree.strip().splitlines()[1:-1]:
        parent, *children = row.split()
        for child in children:
            parents[child] = parent
    return bones, parents


def positions(sample, bones, parents):
    root = sample["root"]
    coords = {"root": Vector(root[:3])}
    global_axes = {"root": rotation(root[3:])}
    for joint, parent in parents.items():
        axis, offset, channels = bones[joint]
        angles = dict(zip(channels, sample.get(joint, []), strict=True))
        local = rotation([angles.get(key, 0) for key in ("rx", "ry", "rz")])
        global_axes[joint] = global_axes[parent] @ axis @ local @ axis.transposed()
        coords[joint] = coords[parent] + global_axes[joint] @ offset
    return {k: v * METRES for k, v in coords.items()}


def samples(filename):
    result = []
    for line in (BASE / filename).read_text().splitlines():
        if not line or line[0] in "#:":
            continue
        name, *values = line.split()
        if name.isdigit():
            result.append({})
        else:
            result[-1][name] = list(map(float, values))
    return result[::4]


bones, parents = parse_skeleton()
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
markers = {}
for name in ["root", *parents]:
    marker = bpy.data.objects.new(name, None)
    scene.collection.objects.link(marker)
    marker.empty_display_size = 0.025
    markers[name] = marker

clips = {}
frame = 1
for number, label in [(15, "walk"), (33, "stop"), (27, "turn")]:
    start = frame
    scene.timeline_markers.new(label, frame=frame)
    for sample in samples(f"16_{number}.amc"):
        for joint, pos in positions(sample, bones, parents).items():
            marker = markers[joint]
            marker.location = (pos.x, -pos.z, pos.y)
            marker.keyframe_insert("location", frame=frame)
        frame += 1
    clips[label] = []
    for i in range(start, frame):
        scene.frame_set(i)
        pose = {}
        for name, marker in markers.items():
            x, y, z = marker.matrix_world.translation
            pose[name] = [x, z, -y]
        clips[label].append(pose)
    print(label, start, frame - 1)
scene.frame_end = frame - 1
scene.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=str(BASE / "subject16.blend"))
(BASE / "poses.json").write_text(json.dumps(clips))
