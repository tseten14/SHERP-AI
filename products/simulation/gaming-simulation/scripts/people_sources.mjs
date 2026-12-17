// Development-only. Decode the approved Tevy v1 characters without downsampling.
// No runtime network clients, cache lookups, JPEG conversion or repository assets.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  readFile,
  writeFile,
  mkdir,
  copyFile,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, isAbsolute } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";

const actors = {
  cyclist: [
    "cyclist",
    "e345ba216132d32217d099b6c4bbbdb2e8370d58a1c5bee38ee107facd80ebc5",
  ],
  worker: [
    "road-worker",
    "5848e10e10f67492467ac8186e99b95f40594e33966de255ed8a83192afd1ae5",
  ],
  walker: [
    "dog-walker",
    "404a67373dcd4200035c04fa9a6fd53b7156ef35397acef7ef9bc2db1d0ed1d5",
  ],
  hiker: [
    "hiker",
    "b9501891adfc528f7c5d33271a71b4cdb183371b30353892eb239ceb0e3d33fd",
  ],
  pedestrian: [
    "casual-walker",
    "60f7fec2c35fc46b848d99da4c67f43213eea6d8464aa05ac683ffacf2a576d7",
  ],
};
const profile = process.env.SHERPAI_GAME_DATA;
if (!profile || !isAbsolute(profile))
  throw Error("Set SHERPAI_GAME_DATA to a scratch profile");
const dir = join(profile, "people");
const src = join(dir, "src");
await mkdir(src, { recursive: true });
const hash = (data) => createHash("sha256").update(data).digest("hex");

async function input(name, slug, expected) {
  const url = "https://tevy.dev/models/" + slug + "/v1/lod0.glb";
  const path = join(src, slug + ".glb");
  let buffer;
  try {
    buffer = await readFile(path);
  } catch (err) {
    if (err.code !== "ENOENT" || !process.argv.includes("--fetch")) throw err;
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    });
    if (
      !response.ok ||
      Number(response.headers.get("content-length")) > 3500000
    )
      throw Error("Download " + response.status);
    buffer = new Uint8Array(await response.arrayBuffer());
    if (hash(buffer) !== expected)
      throw Error("Asset digest mismatch: " + name);
    await writeFile(path, buffer, { flag: "wx" });
  }
  if (hash(buffer) !== expected) throw Error("Asset digest mismatch: " + name);
  return { buffer, url };
}

async function decode(basis, texture) {
  const ktx = new basis.KTX2File(texture.getImage());
  try {
    if (!ktx.startTranscoding()) throw Error("Invalid KTX2");
    const width = ktx.getWidth(),
      height = ktx.getHeight();
    const rgba = new Uint8Array(ktx.getImageTranscodedSizeInBytes(0, 0, 0, 13));
    if (!ktx.transcodeImage(rgba, 0, 0, 0, 13, 0, -1, -1))
      throw Error("Could not transcode to RGBA8");
    if (width * height * 4 !== rgba.length)
      throw Error("Invalid texture dimensions");
    const pixels = sharp(rgba, { raw: { width, height, channels: 4 } });
    const png = await (ktx.getHasAlpha() ? pixels : pixels.removeAlpha())
      .png()
      .toBuffer();
    texture.setImage(png).setMimeType("image/png");
    return [width, height];
  } finally {
    ktx.close();
    ktx.delete();
  }
}

const require = createRequire(import.meta.url);
const lib = dirname(
  require.resolve("three/examples/jsm/libs/basis/basis_transcoder.js"),
);
const scratch = await mkdtemp(join(tmpdir(), "sherpai-people-"));
try {
  const modulePath = join(scratch, "basis.cjs");
  await copyFile(join(lib, "basis_transcoder.js"), modulePath);
  const basis = await require(modulePath)({
    wasmBinary: await readFile(join(lib, "basis_transcoder.wasm")),
  });
  basis.initializeBasis();
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const sources = {};
  for (const [name, [slug, expected]] of Object.entries(actors)) {
    const { buffer, url } = await input(name, slug, expected);
    const doc = await io.readBinary(buffer);
    const root = doc.getRoot();
    const joints = root
      .listSkins()[0]
      .listJoints()
      .map((j) => j.getName());
    const clips = root.listAnimations().map((c) => c.getName());
    if (
      joints.length !== 55 ||
      !["calf_L", "head", "spine"].every((key) => joints.includes(key)) ||
      !["walk", "idle"].every((key) => clips.includes(key))
    )
      throw Error("Unexpected rig " + slug);
    const textures = [];
    for (const [i, t] of root.listTextures().entries()) {
      textures.push(await decode(basis, t));
      t.setURI("pbr-" + i + ".png");
    }
    for (const ext of root.listExtensionsUsed()) {
      if (
        ["EXT_meshopt_compression", "KHR_texture_basisu"].includes(
          ext.extensionName,
        )
      )
        ext.dispose();
    }
    const folder = join(dir, "decoded", name);
    await mkdir(folder, { recursive: true });
    await io.write(join(folder, "model.gltf"), doc);
    const triangles =
      root.listMeshes()[0].listPrimitives()[0].getIndices().getCount() / 3;
    sources[name] = {
      model: slug,
      rigged: true,
      url,
      sha256: expected,
      license: "CC0-1.0",
      textures,
      triangles,
    };
    console.log(name, triangles, textures);
  }
  await writeFile(
    join(dir, "sources.json"),
    JSON.stringify(sources, null, 2) + "\n",
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
