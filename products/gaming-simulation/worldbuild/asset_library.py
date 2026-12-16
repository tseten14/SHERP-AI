"""Prepare a metric cabinet and verify licensed skinned characters in Blender."""

from pathlib import Path
import hashlib
import json
import os
import sys
import bpy
from mathutils import Vector

ROOT = (
    Path(
        os.environ.get(
            "SHERPAI_GAME_DATA",
            Path.home() / "Library/Application Support/SherpAI/Gaming Simulation",
        )
    )
    / "ann-arbor"
)
MOBILITY = Path(__file__).resolve().parents[3] / "apps/web/public/realworld/mobility"


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def cabinet():
    reset()
    folder = ROOT / "props"
    bpy.ops.import_scene.gltf(filepath=str(folder / "cabinet-source.glb"))
    obj = next(o for o in bpy.context.selected_objects if o.type == "MESH")
    bpy.context.view_layer.objects.active = obj
    obj.name = "Signal cabinet"
    obj.dimensions = (0.82, 0.51, 1.40)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.location.z = -min(v.co.z for v in obj.data.vertices)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=False)
    mod = obj.modifiers.new("Street furniture LOD", "DECIMATE")
    mod.ratio = 0.025
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.uv.smart_project()
    bpy.ops.object.mode_set(mode="OBJECT")
    mat = bpy.data.materials.new("Powder-coated green steel")
    mat.diffuse_color = (0.19, 0.24, 0.205, 1)
    mat.roughness = 0.63
    mat.metallic = 0.35
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    bpy.ops.export_scene.gltf(
        filepath=str(folder / "cabinet.glb"), export_format="GLB", use_selection=True
    )
    scene = bpy.context.scene
    for pos, energy, size in [((2, -3, 4), 470, 4), ((-2, 0, 2), 175, 2)]:
        bpy.ops.object.light_add(type="AREA", location=pos)
        light = bpy.context.object
        light.data.energy = energy
        light.data.shape = "DISK"
        light.data.size = size
        light.rotation_euler = (
            (Vector((0, 0, 0.65)) - light.location).to_track_quat("-Z", "Y").to_euler()
        )
    bpy.ops.object.camera_add(location=(2, -3, 1.8))
    scene.camera = bpy.context.object
    scene.camera.rotation_euler = (
        (Vector((0, 0, 0.7)) - scene.camera.location)
        .to_track_quat("-Z", "Y")
        .to_euler()
    )
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 1.8
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 8
    scene.render.resolution_x = scene.render.resolution_y = 384
    scene.render.resolution_percentage = 100
    scene.render.filepath = str(folder / "cabinet-inspection.png")
    bpy.ops.render.render(write_still=True)
    return dict(
        triangles=len(obj.data.polygons),
        size_m=list(obj.dimensions),
        uv_layers=len(obj.data.uv_layers),
    )


def character(name, library=MOBILITY):
    reset()
    source = library / name / "model.gltf"
    bpy.ops.import_scene.gltf(filepath=str(source))
    rig = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    meshes = [
        o
        for o in bpy.context.scene.objects
        if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers)
    ]
    assert meshes and all(o.data.uv_layers for o in meshes)
    bad = sum(
        1
        for o in meshes
        for v in o.data.vertices
        if abs(sum(g.weight for g in v.groups) - 1) > 0.02
    )
    assert bad == 0, (name, bad)
    mesh = max(meshes, key=lambda o: len(o.data.vertices))

    def positions():
        bpy.context.view_layer.update()
        m = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
        return [v.co.copy() for v in m.data.vertices]

    poses = {}
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    for limb in ("forearm_L", "calf_R", "spine"):
        bone = rig.pose.bones.get(limb)
        assert bone is not None, (name, limb)
        original = bone.matrix_basis.copy()
        original_mode = bone.rotation_mode
        before = positions()
        bone.rotation_mode = "XYZ"
        bone.rotation_euler.x += 0.45
        after = positions()
        delta = max((a - b).length for a, b in zip(after, before))
        assert delta > 0.001, (name, limb)
        poses[limb] = delta
        bone.rotation_mode = original_mode
        bone.matrix_basis = original
    for label, rotations in {
        "running_stride": [
            ("thigh_L", 0, 0.52),
            ("calf_L", 0, -0.85),
            ("thigh_R", 0, -0.38),
            ("upperarm_L", 0, -0.50),
        ],
        "turning": [("spine", 1, 0.24), ("neck", 1, 0.2), ("thigh_R", 1, -0.12)],
    }.items():
        original = {}
        before = positions()
        for joint, axis, angle in rotations:
            bone = rig.pose.bones[joint]
            original[joint] = (bone.rotation_mode, bone.matrix_basis.copy())
            bone.rotation_mode = "XYZ"
            bone.rotation_euler[axis] += angle
        delta = max((a - b).length for a, b in zip(positions(), before))
        assert delta > 0.02
        poses[label] = delta
        for joint, (mode, basis) in original.items():
            rig.pose.bones[joint].rotation_mode = mode
            rig.pose.bones[joint].matrix_basis = basis
    for track in rig.animation_data.nla_tracks:
        track.mute = False
    output = ROOT / "characters"
    output.mkdir(exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(output / (name + ".glb")),
        export_format="GLB",
        export_animations=True,
    )
    return dict(
        source_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),
        bones=len(rig.data.bones),
        weighted_meshes=len(meshes),
        invalid_weights=bad,
        limb_displacement=poses,
        source_clips=[a["name"] for a in json.loads(source.read_text())["animations"]],
    )


if "--people" in sys.argv:
    people = ROOT.parent / "people"
    names = ("walker", "hiker", "pedestrian", "worker", "cyclist")
    report = {n: character(n, people / "decoded") for n in names}
    (people / "rigs.json").write_text(json.dumps(report, indent=2))
else:
    report = (
        json.loads((ROOT / "library-report.json").read_text())
        if "--characters-only" in sys.argv
        else {"cabinet": cabinet()}
    )
    for n in ("pedestrian", "hiker", "walker"):
        report[n] = character(n)
    (ROOT / "library-report.json").write_text(json.dumps(report, indent=2))
