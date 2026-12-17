"""Assemble the final source geometry and render a georeferenced overview in Blender."""

import os
import json
from pathlib import Path
import bpy
from mathutils import Vector

data = (
    Path(
        os.environ.get(
            "SHERPAI_GAME_DATA",
            Path.home() / "Library/Application Support/SherpAI/Gaming Simulation",
        )
    )
    / "ann-arbor"
)
catalog = json.loads((data / "world.json").read_text())
target = data / "art/ann_arbor_world_v004.blend"
if target.exists():
    raise FileExistsError(target)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Ann Arbor · downtown and Central Campus"
for key, chunk in catalog["chunks"].items():
    bpy.ops.import_scene.gltf(filepath=str(data / "chunks" / chunk["file"]))
    for obj in bpy.context.selected_objects:
        if obj.parent is None:
            obj.location.x += chunk["origin"][0]
            obj.location.y += chunk["origin"][1]
scene.world = bpy.data.worlds.new("Daylight")
scene.world.color = (0.29, 0.33, 0.38)
bpy.ops.object.light_add(type="SUN", rotation=(0.62, -0.48, 0.27))
bpy.context.object.data.energy = 3.0
bpy.ops.object.camera_add(location=(-580, -800, 660))
scene.camera = bpy.context.object
scene.camera.rotation_euler = (
    (Vector((50, 20, 32)) - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
)
scene.camera.data.clip_end = 3500
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = 1700
scene.render.engine = "CYCLES"
scene.cycles.samples = 6
scene.render.resolution_x = 1000
scene.render.resolution_y = 700
scene.render.resolution_percentage = 100
scene.render.filepath = str(data / "art/world-overview.png")
bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
bpy.ops.render.render(write_still=True)
