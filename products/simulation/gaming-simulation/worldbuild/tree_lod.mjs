// Bake physical bark and leaf clusters once. The runtime only reads the packed mesh.
import { NodeIO, Accessor } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { compactPrimitive, prune, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { join } from "node:path";
import { stat } from "node:fs/promises";

const root =
  process.env.SHERPAI_GAME_DATA ??
  join(homedir(), "Library/Application Support/SherpAI/Gaming Simulation");
const art = join(root, "ann-arbor/art/street-pass");
const medium = process.argv.includes("--medium");
const source = join(art, "tree-source");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(join(source, "tree.gltf"));
const mesh = doc.getRoot().listMeshes()[0];
const leaf = mesh
  .listPrimitives()
  .find((p) => p.getMaterial().getName().endsWith("_leaves"));
const crown = execFileSync(
  process.env.SHERPAI_WORLD_PYTHON ?? join(root, "envs/world/bin/python"),
  [
    fileURLToPath(new URL("./tree_crown.py", import.meta.url)),
    source,
    ...(medium ? ["--medium"] : []),
  ],
  { maxBuffer: 12 * 1024 * 1024 },
);
const rows = new Float32Array(crown.buffer, crown.byteOffset, crown.length / 4);
const vertices = [],
  normals = [],
  uv = [],
  triangles = [];
for (let i = 0; i < rows.length; i += 8) {
  vertices.push(rows[i], rows[i + 1], rows[i + 2]);
  normals.push(rows[i + 3], rows[i + 4], rows[i + 5]);
  uv.push(rows[i + 6], rows[i + 7]);
  triangles.push(i / 8);
}
const color = await sharp(
  join(source, "textures/tree_small_02_leaves_diff_1k.jpg"),
)
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const mask = await sharp(join(source, "textures/leaves-alpha.png"))
  .toColourspace("b-w")
  .raw()
  .toBuffer({ resolveWithObject: true });
const { width, height } = color.info;
if (
  mask.info.width !== width ||
  mask.info.height !== height ||
  mask.info.channels !== 1
)
  throw new Error("Leaf alpha and color grids must match");
const pixels = Buffer.alloc(width * height * 4);
for (let i = 0; i < width * height; i++) {
  for (let ch = 0; ch < 3; ch++) pixels[i * 4 + ch] = color.data[i * 3 + ch];
  pixels[i * 4 + 3] = mask.data[i];
}
const rgba = await sharp(pixels, { raw: { width, height, channels: 4 } })
  .png()
  .toBuffer();
const material = leaf.getMaterial();
material
  .setBaseColorTexture(
    doc
      .createTexture("Scanned leaf blades")
      .setImage(rgba)
      .setMimeType("image/png"),
  )
  .setAlphaMode("MASK")
  .setAlphaCutoff(0.42)
  .setDoubleSided(true)
  .setNormalTexture(null)
  .setMetallicRoughnessTexture(null)
  .setRoughnessFactor(0.9);
leaf.dispose();
await doc.transform(weld());
await MeshoptSimplifier.ready;
for (const stem of mesh.listPrimitives()) {
  const pos = stem.getAttribute("POSITION").getArray();
  const target = stem.getMaterial().getName().endsWith("_trunk") ? 2100 : 3900;
  const [ix] = MeshoptSimplifier.simplify(
    new Uint32Array(stem.getIndices().getArray()),
    pos,
    3,
    medium ? Math.round(target * 0.35) : target,
    0.12,
    ["Permissive", "Prune"],
  );
  stem.setIndices(
    doc.createAccessor().setType(Accessor.Type.SCALAR).setArray(ix),
  );
  compactPrimitive(stem);
}
const buf = doc.getRoot().listBuffers()[0];
const accessor = (type, arr) =>
  doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
mesh.addPrimitive(
  doc
    .createPrimitive()
    .setMaterial(material)
    .setAttribute("POSITION", accessor("VEC3", new Float32Array(vertices)))
    .setAttribute("NORMAL", accessor("VEC3", new Float32Array(normals)))
    .setAttribute("TEXCOORD_0", accessor("VEC2", new Float32Array(uv)))
    .setIndices(accessor("SCALAR", new Uint32Array(triangles))),
);
await doc.transform(weld(), prune());
for (const a of doc.getRoot().listAccessors()) a.setBuffer(buf);
const dest = join(art, medium ? "street-tree-mid.glb" : "street-tree.glb");
await io.write(dest, doc);
console.log(
  "Street tree",
  mesh.listPrimitives().map((p) => p.getIndices().getCount() / 3),
  "triangles by surface;",
  (await stat(dest)).size,
  "bytes.",
);
