"""Capture a constant-light sedan material comparison without replacing its rig."""
import argparse
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector


COATS = {
    "paint_body": {"metalness": .58, "roughness": .285},
    "paint": {"metalness": .56, "roughness": .31},
    "light_front": {"metalness": 0, "roughness": .18},
    "light_rear": {"metalness": 0, "roughness": .20},
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for item in tuple(bpy.data.materials):
        if item.users == 0:
            bpy.data.materials.remove(item)
    asset = Path(__file__).resolve().parents[2] / "public/realworld/mobility/sedan-detail/model.gltf"
    previous = set(bpy.data.materials)
    bpy.ops.import_scene.gltf(filepath=str(asset))
    imported = {item.name: item for item in bpy.data.materials if item not in previous}

    if args.preview:
        stage = bpy.context.scene
        bpy.ops.mesh.primitive_plane_add(size=200)
        neutral = bpy.data.materials.new("Studio backdrop")
        neutral.diffuse_color = (.12, .135, .15, 1)
        bpy.context.object.data.materials.append(neutral)
        bpy.ops.object.camera_add(location=(6.1, 7.1, 3.2))
        camera = bpy.context.object
        camera.rotation_euler = (Vector((0, 0, .7)) - camera.location).to_track_quat("-Z", "Y").to_euler()
        camera.data.type = "ORTHO"
        camera.data.ortho_scale = 6.5
        stage.camera = camera
        for where, power, size in (((3, 2, 7), 1500, 6), ((-4, -3, 5), 900, 5)):
            bpy.ops.object.light_add(type="AREA", location=where)
            lamp = bpy.context.object
            lamp.rotation_euler = (-lamp.location).to_track_quat("-Z", "Y").to_euler()
            lamp.data.energy = power
            lamp.data.size = size
        stage.world.use_nodes = True
        stage.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.31, .38, .48, 1)
        stage.world.node_tree.nodes["Background"].inputs["Strength"].default_value = .52
        stage.render.engine = "CYCLES"
        stage.cycles.samples = 12
        stage.cycles.use_denoising = True
        stage.render.resolution_x = 1060
        stage.render.resolution_y = 700
        stage.render.resolution_percentage = 100
        stage.render.filepath = str(output / "sedan-before.png")
        bpy.ops.render.render(write_still=True)

    for name, values in COATS.items():
        shader = imported[name].node_tree.nodes.get("Principled BSDF")
        shader.inputs["Metallic"].default_value = values["metalness"]
        shader.inputs["Roughness"].default_value = values["roughness"]
    (output / "sedan-finish.json").write_text(json.dumps(COATS, indent=2) + "\n")

    if args.preview:
        stage.render.filepath = str(output / "sedan-after.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
