"""Render an original street cabinet reference with Blender in a fresh factory scene."""

from pathlib import Path
import bpy
from mathutils import Vector
import os

root = Path(
    os.environ.get(
        "SHERPAI_GAME_DATA",
        Path.home() / "Library/Application Support/SherpAI/Gaming Simulation",
    )
)
out = root / "ann-arbor/props"
out.mkdir(exist_ok=True)
scene = bpy.context.scene
assert not bpy.data.filepath
bpy.data.objects.remove(scene.objects["Cube"], do_unlink=True)


def panel(name, location, size, color):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new("Sheet metal bends", "BEVEL")
    bevel.width = 0.012
    bevel.segments = 3
    obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    obj.data.materials.append(mat)


panel("Weatherproof enclosure", (0, 0, 0.67), (0.75, 0.44, 1.34), (0.28, 0.33, 0.30))
panel("Plinth", (0, 0, 0.065), (0.82, 0.52, 0.13), (0.3, 0.29, 0.27))
panel("Rain cap", (0, 0, 1.35), (0.82, 0.50, 0.07), (0.23, 0.27, 0.25))
panel("Door", (0, -0.231, 0.70), (0.69, 0.026, 1.18), (0.31, 0.36, 0.33))
panel("Latch", (0.23, -0.257, 0.70), (0.035, 0.045, 0.12), (0.115, 0.12, 0.12))
for i in range(5):
    panel(
        "Vent",
        (-0.11, -0.25, 0.98 + i * 0.036),
        (0.29, 0.02, 0.014),
        (0.14, 0.16, 0.15),
    )
scene.camera.location = (2, -3, 1.9)
scene.camera.rotation_euler = (
    (Vector((0, 0, 0.69)) - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
)
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = 1.82
scene.render.engine = "CYCLES"
scene.cycles.samples = 12
scene.render.resolution_x = scene.render.resolution_y = 448
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.filepath = str(out / "cabinet.png")
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out / "cabinet-reference.blend"))
