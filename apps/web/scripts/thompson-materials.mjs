// Extract the original masonry albedo tiles from the reviewed Higgsfield export.
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const input = process.argv[2];
if (!input) throw Error("Usage: thompson-materials.mjs <export.glb>");
const require = createRequire(
  resolve(process.env.TRIPO_ASSET_TOOLS ?? ".", "package.json"),
);
const { NodeIO } = require("@gltf-transform/core");
const { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
const sharp = require("sharp");
const document = await new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .readBinary(await readFile(input));
const directory = new URL("../public/realworld/", import.meta.url);
const materials = document.getRoot().listMaterials();
const assets = [];
for (const [name, file] of [
  ["Thompson variegated brick", "thompson-brick.webp"],
  ["Thompson dressed limestone", "thompson-limestone.webp"],
]) {
  const image = materials.find((material) => material.getName() === name)
    ?.getBaseColorTexture()?.getImage();
  if (!image) throw Error(`Missing embedded ${name} albedo`);
  const { data, info } = await sharp(image)
    .resize({ width: 384, height: 384, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 86 })
    .toBuffer({ resolveWithObject: true });
  if (info.size > 60000) throw Error(`${file} exceeds its 60 KB ceiling`);
  assets.push({ file, data, info });
}
for (const { file, data, info } of assets) {
  await writeFile(fileURLToPath(new URL(file, directory)), data);
  console.log(`${file} · ${info.width} × ${info.height} · ${info.size} bytes`);
}
