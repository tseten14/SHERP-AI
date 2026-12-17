"""Render the generated GLB from two angles using a factory Blender scene."""
import bpy
from mathutils import Vector
from pathlib import Path
import os

root = Path(os.environ.get("SHERPAI_GAME_DATA",Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"))
out = root / "model-tests/hunyuan"
scene = bpy.context.scene
assert not bpy.data.filepath
scene.objects["Cube"].hide_render = True
bpy.ops.import_scene.gltf(filepath=str(out/"vehicle.glb"))
subject = [obj for obj in bpy.context.selected_objects if obj.type == "MESH"]
assert subject
scene.render.engine = "CYCLES"
scene.cycles.samples = 5
scene.render.resolution_x = scene.render.resolution_y = 448
scene.render.resolution_percentage = 100
for i,pos in enumerate([(2.8,-3,1.8),(-2.5,2.9,1.8)]):
    scene.camera.location = pos
    scene.camera.rotation_euler = (-Vector(pos)).to_track_quat("-Z","Y").to_euler()
    scene.render.filepath = str(out / f"inspection-{i}.png")
    bpy.ops.render.render(write_still=True)
