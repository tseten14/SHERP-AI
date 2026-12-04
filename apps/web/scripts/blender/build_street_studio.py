"""Author original meter-scale SherpAI assets and tileable PBR maps in Blender."""
import argparse
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector
import numpy as np


ASSETS = {
    "bench": {"dimensions_m": [1.72, 0.94, 0.6], "max_triangles": 800},
    "fire_hydrant": {"dimensions_m": [0.6, 0.86, 0.5], "max_triangles": 760},
    "street_lamp": {"dimensions_m": [0.466, 6.04, 0.466], "max_triangles": 420},
    "parking_meter": {"dimensions_m": [0.24, 1.38, 0.20], "max_triangles": 260},
    "waste_basket": {"dimensions_m": [0.5, 0.76, 0.5], "max_triangles": 520},
    "manhole": {"dimensions_m": [0.64, 0.03, 0.64], "max_triangles": 300},
}


def material(name, color, roughness, metallic=0.0):
    item = bpy.data.materials.new(name)
    item.use_nodes = True
    item.diffuse_color = (*color, 1)
    shader = item.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return item


def add_finish(obj, finish):
    obj.data.materials.append(finish)
    return obj


def box(center, size, finish, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        edge = obj.modifiers.new("Machined edges", "BEVEL")
        edge.width = bevel
        edge.segments = 1
        bpy.ops.object.modifier_apply(modifier=edge.name)
    return add_finish(obj, finish)


def tube(start, end, lower_radius, upper_radius, finish, sides=12):
    start, end = Vector(start), Vector(end)
    axis = end - start
    bpy.ops.mesh.primitive_cone_add(
        vertices=sides, radius1=lower_radius, radius2=upper_radius,
        depth=axis.length, location=(start + end) / 2,
    )
    obj = bpy.context.object
    obj.rotation_euler = axis.to_track_quat("Z", "Y").to_euler()
    for face in obj.data.polygons:
        face.use_smooth = abs(face.normal.z) < 0.92
    return add_finish(obj, finish)


def post(bottom, top, r0, r1, finish, sides=12):
    return tube((0, 0, bottom), (0, 0, top), r0, r1, finish, sides)


def bench():
    cedar = material("Oiled cedar", (.29, .135, .055), .68)
    cast = material("Painted cast frame", (.035, .045, .043), .55, .28)
    for y in (-.192, -.085, .022, .129):
        box((0, y, .47), (1.72, .097, .045), cedar, .006)
    for y, z in ((.166, .611), (.198, .741), (.230, .871)):
        slat = box((0, y, z), (1.72, .044, .125), cedar, .006)
        slat.rotation_euler.x = math.radians(-14)
    for x in (-.66, .66):
        box((x, -.025, .024), (.13, .55, .048), cast)
        for y, end in ((-.217, -.179), (.178, .121)):
            tube((x, y, .038), (x, end, .461), .029, .023, cast, 8)
        tube((x, .114, .44), (x, .256, .94), .027, .018, cast, 8)
        tube((x, -.205, .641), (x, .175, .667), .020, .022, cast, 8)
        tube((x, -.205, .641), (x, -.200, .461), .019, .018, cast, 8)


def hydrant():
    enamel = material("Oxide-red enamel", (.45, .048, .024), .48, .12)
    metal = material("Galvanized fittings", (.29, .26, .20), .53, .52)
    post(0, .055, .194, .19, enamel, 14)
    post(.055, .136, .19, .143, enamel, 14)
    post(.128, .679, .128, .147, enamel, 14)
    post(.680, .710, .172, .172, enamel, 14)
    post(.710, .773, .17, .123, enamel, 14)
    post(.773, .808, .123, .054, enamel, 14)
    post(.806, .855, .054, .043, metal, 5)
    for x, y, z, radius in ((1, 0, .455, .070), (-1, 0, .455, .070), (0, -1, .515, .093)):
        tube((x*.10, y*.10, z), (x*.223, y*.223, z), radius, radius*1.13, enamel, 10)
        tube((x*.223, y*.223, z), (x*.251, y*.251, z), radius*1.12, radius*.90, metal, 8)
        tube((x*.249, y*.249, z), (x*.283, y*.283, z), radius*.41, radius*.41, metal, 5)
    for angle in range(0, 360, 90):
        angle = math.radians(angle)
        x, y = .143 * math.cos(angle), .143 * math.sin(angle)
        tube((x, y, .705), (x, y, .729), .015, .015, metal, 6)


def lamp():
    frame = material("Dark satin pole and canopy", (.044, .057, .054), .51, .42)
    lens = material("Etched lamp glass", (.42, .46, .40), .41)
    post(0, .12, .174, .148, frame, 14)
    post(.12, .52, .12, .073, frame, 12)
    post(.52, 5.60, .065, .038, frame, 12)
    post(5.6, 5.69, .045, .128, frame, 12)
    post(5.69, 5.94, .114, .202, lens, 10)
    post(5.94, 5.985, .233, .213, frame, 12)
    post(5.985, 6.04, .213, .054, frame, 12)
    for angle in range(0, 360, 90):
        angle = math.radians(angle)
        x, y = math.cos(angle), math.sin(angle)
        tube((x*.116, y*.116, 5.69), (x*.203, y*.203, 5.945), .010, .012, frame, 6)


def meter():
    case = material("Anodized parking meter", (.16, .22, .22), .54, .36)
    inset = material("Dark display lens", (.035, .07, .064), .30, .13)
    post(0, .066, .082, .073, case, 10)
    post(.062, 1.115, .038, .035, case, 10)
    box((0, 0, 1.198), (.241, .173, .36), case, .023)
    box((0, -.085, 1.254), (.160, .012, .101), inset, .009)
    box((0, -.087, 1.135), (.090, .010, .028), inset)
    box((0, .001, 1.351), (.169, .121, .049), case, .01)


def manhole():
    iron = material("Oxidized cast iron", (.097, .080, .065), .82, .24)
    tread = material("Polished tread", (.142, .130, .117), .72, .40)
    post(0, .014, .32, .31, iron, 24)
    post(.014, .023, .286, .282, iron, 24)
    for i in range(-3, 4):
        x = i * .063
        half_length = math.sqrt(.242**2 - x**2)
        box((x, 0, .026), (.015, 2*half_length, .006), tread)


def basket():
    enamel = material("Green powder-coated steel", (.052, .084, .065), .57, .22)
    rim = material("Dark rolled rim", (.027, .033, .028), .62, .34)
    post(0, .06, .21, .21, rim, 14)
    post(.06, .66, .183, .212, enamel, 14)
    # Mesh the open lip independently so its top edge reads as an actual ring.
    sides = 16
    rings = [(radius, z) for z, radius in ((.646, .231), (.750, .250), (.750, .189), (.658, .185))]
    verts = [(radius*math.cos(i*math.tau/sides), radius*math.sin(i*math.tau/sides), z)
             for radius, z in rings for i in range(sides)]
    faces = [(ring*sides+i, ring*sides+(i+1)%sides,
              ((ring+1)%4)*sides+(i+1)%sides, ((ring+1)%4)*sides+i)
             for ring in range(4) for i in range(sides)]
    mesh = bpy.data.meshes.new("Hollow rolled lip")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Open basket lip", mesh)
    bpy.context.collection.objects.link(obj)
    add_finish(obj, rim)
    post(.652, .66, .188, .188, rim, 16)


BUILD = dict(zip(ASSETS, (bench, hydrant, lamp, meter, basket, manhole), strict=True))


def group_materials(objects, label):
    groups = {}
    for obj in objects:
        groups.setdefault(obj.data.materials[0], []).append(obj)
    for finish, parts in groups.items():
        bpy.ops.object.select_all(action="DESELECT")
        for part in parts:
            part.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        if len(parts) > 1:
            bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = f"{label} · {finish.name}"
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        yield obj


def make_asset(kind, output):
    old = set(bpy.data.objects)
    BUILD[kind]()
    parts = [obj for obj in bpy.context.scene.objects if obj not in old]
    items = list(group_materials(parts, kind))
    bpy.ops.object.select_all(action="DESELECT")
    for item in items:
        item.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(output / f"{kind}.glb"),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=False,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    return items


def noise(size, cells, seed):
    """Periodic cubic value noise. Every lookup wraps both texture axes."""
    grid = np.random.default_rng(seed).random((cells, cells), dtype=np.float32)
    coords = np.arange(size, dtype=np.float32) * cells / size
    base = coords.astype(int)
    f = coords - base
    ease = f * f * (3 - 2 * f)
    next_index = (base + 1) % cells
    top = grid[base[:, None], base] * (1 - ease) + grid[base[:, None], next_index] * ease
    bottom = grid[next_index[:, None], base] * (1 - ease) + grid[next_index[:, None], next_index] * ease
    return top * (1 - ease[:, None]) + bottom * ease[:, None]


def image(name, values, output, srgb=False):
    h, w = values.shape[:2]
    texture = bpy.data.images.new(name, width=w, height=h, alpha=False)
    texture.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = values
    texture.pixels.foreach_set(np.clip(rgba, 0, 1).ravel())
    texture.filepath_raw = str(output / (name + ".png"))
    texture.file_format = "PNG"
    texture.save()
    texture.pack()
    return texture


def textures(output):
    size = 512
    noise_band = lambda cells, seed: noise(size, cells, seed) - .5
    macro = noise_band(5, 14) * .24 + noise_band(13, 17) * .18
    grains = noise_band(103, 103) * .51 + noise_band(196, 22) * .32 + noise_band(311, 31) * .14
    grit = np.maximum(grains - .105, 0)
    tone = np.clip(.36 + macro * .10 + grains * .22 + grit * .20, .21, .53)
    color = image("asphalt-color", tone[:, :, None] * np.array([1.03, 1.01, .985]), output, True)
    height = (grains + grit * .65) * .0029
    step = 2.8 / size
    du = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) / (2 * step)
    dv = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) / (2 * step)
    normals = np.stack((-du, -dv, np.ones_like(du)), axis=-1)
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True)
    normal = image("asphalt-normal", .5 + normals * .5, output)
    roughness = .83 + macro * .21 - grit * .48
    rough = image("asphalt-rough", roughness[:, :, None], output)

    grass = .49 + noise_band(73, 65) * .27 + noise_band(163, 81) * .43 + noise_band(33, 29) * .11
    cement = .50 + noise_band(37, 4) * .14 + noise_band(129, 15) * .15 + noise_band(255, 7) * .19
    gravel = .49 + noise_band(122, 22) * .37 + noise_band(228, 71) * .28 + noise_band(62, 6) * .17
    ground = image("ground-detail", np.stack((grass, cement, gravel), axis=-1), output)
    return color, normal, rough, ground


def texture_node(tree, texture):
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = texture
    return tex


def swatch(center, size, finish, tile_m):
    obj = box(center, size, finish)
    uv = obj.data.uv_layers.active.data
    for loop in obj.data.loops:
        point = obj.matrix_world @ obj.data.vertices[loop.vertex_index].co
        uv[loop.index].uv = (point.x / tile_m, point.y / tile_m)


def show_studio(maps, output):
    asphalt = material("Asphalt · 2.8m tile", (.09, .09, .08), .83)
    tree = asphalt.node_tree
    shader = tree.nodes.get("Principled BSDF")
    color, normal, roughness, ground = maps
    tree.links.new(texture_node(tree, color).outputs["Color"], shader.inputs["Base Color"])
    xyz = tree.nodes.new("ShaderNodeNormalMap")
    tree.links.new(texture_node(tree, normal).outputs["Color"], xyz.inputs["Color"])
    tree.links.new(xyz.outputs["Normal"], shader.inputs["Normal"])
    tree.links.new(texture_node(tree, roughness).outputs["Color"], shader.inputs["Roughness"])
    cement = material("Concrete with baked mineral grain", (.44, .425, .38), .91)
    tree = cement.node_tree
    rgb = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(texture_node(tree, ground).outputs["Color"], rgb.inputs["Color"])
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (.25, .23, .20, 1)
    ramp.color_ramp.elements[1].color = (.59, .56, .49, 1)
    tree.links.new(rgb.outputs["Green"], ramp.inputs["Fac"])
    tree.links.new(ramp.outputs["Color"], tree.nodes.get("Principled BSDF").inputs["Base Color"])
    swatch((0, -.5, -.065), (9.2, 3.2, .12), asphalt, 2.8)
    swatch((0, 1.65, -.05), (9.2, 1.2, .1), cement, 2.0)
    backdrop = material("Neutral studio foundation", (.095, .105, .12), .94)
    box((0, 0, -.18), (200, 200, .08), backdrop)
    bpy.ops.object.camera_add(location=(8.5, -13.7, 7.4))
    camera = bpy.context.object
    camera.rotation_euler = (Vector((.15, .15, 2.7))-camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 13.6
    scene = bpy.context.scene
    scene.camera = camera
    bpy.ops.object.light_add(type="AREA", location=(-3.5, -5, 8))
    key = bpy.context.object
    key.data.energy = 1550
    key.data.shape = "DISK"
    key.data.size = 7
    key.rotation_euler = (Vector((0, 0, 1)) - key.location).to_track_quat("-Z", "Y").to_euler()
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.35, .39, .46, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = .45
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 840
    scene.render.resolution_percentage = 100
    scene.render.filepath = str(output / "studio-preview.png")
    bpy.ops.wm.save_as_mainfile(filepath=str(output / "street-studio.blend"), check_existing=False)
    bpy.ops.render.render(write_still=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for database in (bpy.data.materials, bpy.data.images):
        for block in tuple(database):
            if block.users == 0:
                database.remove(block)
    bpy.context.scene.unit_settings.system = "METRIC"
    authored = {}
    for kind in ASSETS:
        authored[kind] = make_asset(kind, output)
    metadata = {"blender_version": bpy.app.version_string, "assets": ASSETS}
    (output / "geometry.json").write_text(json.dumps(metadata, indent=2) + "\n")
    maps = textures(output)
    if args.preview:
        for (kind, meshes), x, y in zip(authored.items(), (-2.8, -.9, 1.0, 2.0, 2.75, 3.5), (1.32, -.65, 1.3, .4, -.8, 1.5)):
            for mesh in meshes:
                mesh.location.x = x
                mesh.location.y = y
        show_studio(maps, output)


if __name__ == "__main__":
    main()
