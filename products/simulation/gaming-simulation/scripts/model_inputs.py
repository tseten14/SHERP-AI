"""Render original model inputs and validate Blender armature deformation in a factory scene."""
from mathutils import Vector
from pathlib import Path
import bpy
import math
import os

root = Path(os.environ.get("SHERPAI_GAME_DATA", Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"))
out = root / "model-tests/inputs"
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
cube = scene.objects["Cube"]
cube.scale = (1.5,0.9,.55)
def paint(obj, name, color):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color,1)
    obj.data.materials.append(mat)
paint(cube, "Ceramic blue", (.04,.24,.55))
bpy.ops.mesh.primitive_cube_add(size=1,location=(.35,0,.86))
cab = bpy.context.object
cab.scale = (1.25,1.4,.65)
paint(cab,"Window",(.08,.11,.13))
for x in [-.92,.92]:
    for y in [-.86,.86]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=.35,depth=.23,location=(x,y,-.42),rotation=(math.pi/2,0,0))
        paint(bpy.context.object,"Rubber",(.03,.025,.025))
scene.render.engine = "CYCLES"
scene.cycles.samples = 6
scene.render.resolution_x = 448
scene.render.resolution_y = 448
scene.render.resolution_percentage = 100
camera = scene.camera
for index,pos in enumerate([(5,-6,3.4),(3.7,-6.8,3.2),(2.6,-7.4,3)]):
    camera.location = pos
    camera.rotation_euler = (Vector((0,0,.1))-camera.location).to_track_quat("-Z","Y").to_euler()
    scene.render.film_transparent = True
    scene.render.filepath = str(out / f"angle-{index}.png")
    bpy.ops.render.render(write_still=True)

# A one-bone weighted fixture isolates the skin deformation from camera/mesh generation.
bpy.ops.mesh.primitive_cube_add(size=.5,location=(0,0,0))
mesh = bpy.context.object
bpy.ops.object.armature_add()
rig = bpy.context.object
bone = rig.data.bones[0].name
group = mesh.vertex_groups.new(name=bone)
group.add([v.index for v in mesh.data.vertices],1,"REPLACE")
modifier = mesh.modifiers.new("Local skeleton","ARMATURE")
modifier.object = rig
def vertex():
    bpy.context.view_layer.update()
    return mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices[0].co.copy()
before = vertex()
rig.pose.bones[bone].rotation_mode = "XYZ"
rig.pose.bones[bone].rotation_euler.y = .6
after = vertex()
assert (after-before).length > .05
print("BLENDER_DEFORM_METRES", (after-before).length)
