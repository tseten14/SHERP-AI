// Build local finishes from the reviewed 3D Jutsu exports and the Blender bench.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [masonryFile, cedarFile, targetArg] = process.argv.slice(2);
if (!masonryFile || !cedarFile)
  throw Error("Pass the Higgsfield masonry and bench GLB exports.");
const root = fileURLToPath(new URL("../public/realworld/", import.meta.url));
const out = targetArg ? resolve(targetArg) : join(root, "higgsfield");
const require = createRequire(
  resolve(process.env.TRIPO_ASSET_TOOLS ?? ".", "package.json"),
);
const { NodeIO, TextureInfo } = require("@gltf-transform/core");
const { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
const sharp = require("sharp");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const studio = JSON.parse(
  await readFile(join(root, "studio/manifest.json"), "utf8"),
);
const originals = JSON.parse(
  await readFile(join(root, "tripo/catalog.json"), "utf8"),
);
const woodSource = originals.assets.bench.source;
const masonrySource =
  "https://higgsfield.ai/3d-jutsu/e0975d2e-b241-4f14-9a1f-ed2cacc1e8e2";

const [masonry, cedar, bench] = await Promise.all([
  io.read(resolve(masonryFile)),
  io.read(resolve(cedarFile)),
  io.read(join(root, "studio", studio.assets.bench.file)),
]);
await mkdir(out, { recursive: true });

function albedo(doc, name) {
  const bytes = doc
    .getRoot()
    .listMaterials()
    .find((m) => m.getName() === name)
    ?.getBaseColorTexture()
    ?.getImage();
  if (!bytes) throw Error(`The export has no embedded albedo for ${name}.`);
  return bytes;
}

const clamp = (n) => Math.min(1, Math.max(0, n));
const byte = (n) => Math.round(clamp(n) * 255);

async function masonryDetail(name, filename, isBrick) {
  const size = 256;
  const source = await sharp(albedo(masonry, name))
    .resize(size, size, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  const height = new Float32Array(size * size);
  const packed = Buffer.alloc(size * size * 3);
  for (let i = 0; i < height.length; i++) {
    const [r, g, b] = source.subarray(i * 3, i * 3 + 3);
    const gray = (0.21 * r + 0.72 * g + 0.07 * b) / 255;
    // The brick's mortar is less saturated than the fired clay. Stone joints are darker.
    const face = isBrick ? clamp((r - g - 16) / 15) : clamp((r - 104) / 36);
    height[i] = 0.68 * face + 0.42 * gray;
    packed[i * 3 + 2] = byte(0.94 - 0.13 * face + (0.45 - gray) * 0.1);
  }
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 3;
      packed[i] = byte(0.5 + (at(x - 1, y) - at(x + 1, y)) * 0.31);
      packed[i + 1] = byte(0.5 + (at(x, y + 1) - at(x, y - 1)) * 0.31);
    }
  }
  const bytes = await sharp(packed, {
    raw: { width: size, height: size, channels: 3 },
  })
    .webp({ lossless: true, effort: 6 })
    .toBuffer();
  return {
    ...(await publish(filename, "webp", bytes, 144 * 1024)),
    size,
    source: masonrySource,
  };
}

async function publish(name, ext, bytes, maxBytes) {
  if (bytes.length > maxBytes) throw Error(`${name} exceeds its asset budget.`);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const file = `${name}-${sha256.slice(0, 20)}.${ext}`;
  await writeFile(join(out, file), bytes);
  return { file, bytes: bytes.length, sha256 };
}

const brick = await masonryDetail(
  "Thompson variegated brick",
  "brick-detail",
  true,
);
const limestone = await masonryDetail(
  "Thompson dressed limestone",
  "limestone-detail",
  false,
);

const wood = await sharp(albedo(cedar, "Sealed cedar grain"))
  .resize(256, 128, { fit: "fill" })
  .linear([1.14, 1.19, 1.2], [7, 15, 16])
  .jpeg({ quality: 89 })
  .toBuffer();
const grain = bench
  .createTexture("Higgsfield cedar grain")
  .setMimeType("image/jpeg")
  .setImage(wood);
const slats = bench
  .getRoot()
  .listMeshes()
  .flatMap((mesh) => mesh.listPrimitives())
  .filter((primitive) => primitive.getMaterial()?.getName() === "Oiled cedar");
if (slats.length !== 1)
  throw Error("Expected one cedar primitive on the Blender bench.");
const [slat] = slats;
const position = slat.getAttribute("POSITION");
const normal = slat.getAttribute("NORMAL");
const uv = new Float32Array(position.getCount() * 2);
const p = [],
  n = [];
for (let i = 0; i < position.getCount(); i++) {
  position.getElement(i, p);
  normal.getElement(i, n);
  uv[i * 2] = p[0] / 1.76 + 0.5;
  uv[i * 2 + 1] = (Math.abs(n[1]) >= Math.abs(n[2]) ? p[2] : p[1]) * 3.4;
}
slat.setAttribute(
  "TEXCOORD_0",
  bench
    .createAccessor("Cedar grain UV")
    .setType("VEC2")
    .setArray(uv)
    .setBuffer(position.getBuffer()),
);
slat.getMaterial().setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(grain);
slat
  .getMaterial()
  .getBaseColorTextureInfo()
  .setWrapT(TextureInfo.WrapMode.MIRRORED_REPEAT);
const hybrid = await publish(
  "cedar-bench",
  "glb",
  await io.writeBinary(bench),
  96 * 1024,
);
const { triangles, primitives } = studio.assets.bench;
const manifest = {
  schema_version: 1,
  bench: { ...hybrid, triangles, primitives, source: woodSource },
  masonry: { brick, limestone },
};
await writeFile(
  join(out, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
