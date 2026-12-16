"""Execute with Blender --background --factory-startup --python-exit-code 1 --python scripts/material.py."""
import bpy
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1]
out = root / "generated/material"
out.mkdir(parents=True, exist_ok=True)
images = {}
for role, item in json.loads((root / "assets.json").read_text())["files"].items():
    dest = out / item["url"].split("/")[-1]
    if not dest.exists():
        with urlopen(item["url"], timeout=45) as response:
            dest.write_bytes(response.read(item["size"] + 1))
    assert hashlib.md5(dest.read_bytes()).hexdigest() == item["md5"]
    images[role] = bpy.data.images.load(str(dest))
    assert images[role].size[0] >= 1024

world = bpy.context.scene.world
world.use_nodes = True
env = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
env.image = images["sky"]
world.node_tree.links.new(env.outputs["Color"], world.node_tree.nodes["Background"].inputs["Color"])
mat = bpy.data.materials.new("Asphalt 04")
mat.use_nodes = True
tree = mat.node_tree
shader = tree.nodes["Principled BSDF"]
for role, target in [("color", "Base Color"), ("roughness", "Roughness"), ("normal", "Normal")]:
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = images[role]
    output = node.outputs["Color"]
    if role != "color":
        node.image.colorspace_settings.name = "Non-Color"
    if role == "normal":
        normal = tree.nodes.new("ShaderNodeNormalMap")
        tree.links.new(output, normal.inputs["Color"])
        output = normal.outputs["Normal"]
    tree.links.new(output, shader.inputs[target])
bpy.context.active_object.data.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=str(out / "asphalt.blend"))
