import bpy
import json
import struct
import pathlib
from mathutils.bvhtree import BVHTree
import os

base = pathlib.Path(
    os.environ.get("DRIVING_SEDAN", "apps/web/public/realworld/mobility/sedan-detail")
)
m = json.loads((base / "model.gltf").read_text())
raw = (base / "model.bin").read_bytes()


def read(i):
    a = m["accessors"][i]
    view = m["bufferViews"][a["bufferView"]]
    off = view.get("byteOffset", 0) + a.get("byteOffset", 0)
    fmt = "<" + {5123: "H", 5125: "I", 5126: "3f"}[a["componentType"]]
    return [
        struct.unpack_from(
            fmt, raw, off + j * view.get("byteStride", struct.calcsize(fmt))
        )
        for j in range(a["count"])
    ]


verts = []
faces = []
for part in m["meshes"][0]["primitives"]:
    start = len(verts)
    verts.extend(read(part["attributes"]["POSITION"]))
    ids = [start + i[0] for i in read(part["indices"])]
    faces.extend([ids[j : j + 3] for j in range(0, len(ids), 3)])
tree = BVHTree.FromPolygons(verts, faces, all_triangles=True)


def rear(x, y):
    # The back panel of this glTF is behind z = -2.30 m. Limit ray travel
    # so a seam cannot return the cabin, roughly 58 cm farther inside.
    def panel(at):
        return tree.ray_cast((x, at, -3), (0, 0, 1), 0.70)[0]

    p = panel(y)
    if p is not None:
        return round(p.z, 4)
    # Only bridge narrow seams bounded by matching exterior samples.
    for offset in (0.001, 0.002, 0.003):
        lo, hi = panel(y - offset), panel(y + offset)
        if lo is not None and hi is not None and abs(lo.z - hi.z) < 0.01:
            return round((lo.z + hi.z) / 2, 4)
    raise ValueError(f"No continuous rear panel at {x}, {y}")


out = pathlib.Path(os.environ.get("DRIVING_OUTPUT", "."))
# Fit a narrow recessed brightwork strip and reflectors to the existing rear.
# glTF local basis, converted to Blender Z-up in the source library.
points = []
tris = []
groups = []


def band(x0, x1, y0, y1, style, lift=0.005, n=6):
    start = len(points)
    for j in range(n + 1):
        x = x0 + (x1 - x0) * j / n
        for y in [y0, y1]:
            points.append([round(x, 5), round(y, 5), round(rear(x, y) - lift, 5)])
        if j:
            a = start + 2 * j - 2
            tris.extend([[a, a + 1, a + 2], [a + 2, a + 1, a + 3]])
            groups.extend([style] * 2)


band(-0.595, 0.595, 0.835, 0.889, 0)
band(-0.59, 0.59, 0.864, 0.882, 1, 0.009)
band(-0.061, 0.061, 0.898, 0.935, 1, 0.008, 2)
band(-0.045, 0.045, 0.908, 0.925, 0, 0.011, 2)
for side in [-1, 1]:
    a, b = sorted((0.578 * side, 0.822 * side))
    band(a, b, 0.363, 0.412, 0, n=3)
    band(a + 0.012, b - 0.012, 0.374, 0.401, 2, 0.009, 3)
    band(a + 0.015, b - 0.015, 0.394, 0.401, 3, 0.012, 3)
    a, b = sorted((0.617 * side, 0.856 * side))
    band(a, b, 0.872, 0.895, 0, 0.008, 4)
    band(a + 0.018, b - 0.018, 0.876, 0.89, 1, 0.012, 4)
band(-0.67, 0.67, 0.332, 0.351, 1, 0.005, 10)
colors = ["161c24", "b7c2c8", "992827", "fd6553"]
mesh = bpy.data.meshes.new("Sedan rear trim v1")
obj = bpy.data.objects.new("Sedan rear trim v1", mesh)
mats = []
try:
    mesh.from_pydata([(x, -z, y) for x, y, z in points], [], tris)
    assert not mesh.validate()
    mesh.update()
    for col in colors:
        mat = bpy.data.materials.new("Finish " + col)
        mats.append(mat)
        mat.diffuse_color = [
            (int(col[k : k + 2], 16) / 255) ** 2.2 for k in [0, 2, 4]
        ] + [1.0]
        mesh.materials.append(mat)
    for p, g in zip(mesh.polygons, groups):
        p.material_index = g
        assert p.normal.y > 0
    bpy.data.libraries.write(
        str(out / "sedan-rear-v1.blend"), {obj}, fake_user=True, compress=True
    )
    (out / "sedan-rear-v1.json").write_text(
        json.dumps(
            dict(
                points=points,
                faces=[[*p.vertices, p.material_index] for p in mesh.polygons],
                colors=colors,
            ),
            separators=(",", ":"),
        )
        + "\n"
    )
    print("Validated", len(points), len(tris), min(v[2] for v in points))
finally:
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    for mat in mats:
        bpy.data.materials.remove(mat)
