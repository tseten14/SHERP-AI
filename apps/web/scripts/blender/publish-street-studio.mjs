// Convert Blender's staging output into the static, budgeted browser package.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [sourceArg, targetArg] = process.argv.slice(2);
if (!sourceArg) throw Error("Pass the Blender staging directory.");
const source = resolve(sourceArg);
const target = targetArg
  ? resolve(targetArg)
  : fileURLToPath(new URL("../../public/realworld/studio/", import.meta.url));
const { blender_version: blenderVersion, assets: geometry } = JSON.parse(
  await readFile(join(source, "geometry.json"), "utf8"),
);
if (
  typeof blenderVersion !== "string" ||
  !geometry ||
  !Object.keys(geometry).length
)
  throw Error("Missing Blender export metadata.");
const assets = {};
const maps = {};

await mkdir(target, { recursive: true });
for (const [slot, spec] of Object.entries(geometry)) {
  if (!/^[a-z_]+$/.test(slot)) throw Error("Invalid street asset slot.");
  const file = await readFile(join(source, slot + ".glb"));
  const jsonSize = file.readUInt32LE(12);
  if (
    file.readUInt32LE(0) !== 0x46546c67 ||
    file.readUInt32LE(4) !== 2 ||
    file.readUInt32LE(8) !== file.length ||
    file.readUInt32LE(16) !== 0x4e4f534a
  )
    throw Error(slot + " is not a valid GLB 2 asset.");
  const gltf = JSON.parse(file.toString("utf8", 20, 20 + jsonSize));
  if (
    gltf.extensionsRequired?.length ||
    gltf.buffers?.some((entry) => entry.uri) ||
    gltf.images?.some((entry) => entry.uri) ||
    !gltf.nodes?.length ||
    gltf.animations?.length
  )
    throw Error(slot + " must be self-contained static GLB.");
  const primitives = gltf.meshes.flatMap((entry) => entry.primitives);
  let triangles = 0;
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const primitive of primitives) {
    if (
      (primitive.mode ?? 4) !== 4 ||
      !Number.isInteger(primitive.indices) ||
      primitive.attributes.NORMAL === undefined ||
      !gltf.materials[primitive.material]?.pbrMetallicRoughness
    )
      throw Error(slot + " lacks indexed triangle, normal, or PBR data.");
    triangles += gltf.accessors[primitive.indices].count / 3;
    const position = gltf.accessors[primitive.attributes.POSITION];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], position.min[i]);
      max[i] = Math.max(max[i], position.max[i]);
    }
  }
  const dimensions = max.map((v, i) => v - min[i]);
  if (
    dimensions.some((v) => !Number.isFinite(v) || v <= 0) ||
    Math.abs(min[1]) > 0.01 ||
    Math.abs(dimensions[1] - spec.dimensions_m[1]) >
      Math.max(0.06, spec.dimensions_m[1] * 0.08)
  )
    throw Error(slot + " does not have a meter-scale ground-aligned origin.");
  if (
    !Number.isInteger(triangles) ||
    triangles < 1 ||
    triangles > spec.max_triangles ||
    primitives.length > 2 ||
    file.length > 96 * 1024
  )
    throw Error(
      `${slot} exceeds its budget (${triangles} triangles, ${primitives.length} primitives, ${file.length} bytes).`,
    );
  const sha256 = createHash("sha256").update(file).digest("hex");
  const name = slot + "-" + sha256.slice(0, 20) + ".glb";
  await writeFile(join(target, name), file);
  assets[slot] = {
    file: name,
    bytes: file.length,
    triangles,
    primitives: primitives.length,
    sha256,
    dimensions_m: spec.dimensions_m,
    mesh_dimensions_m: dimensions.map((v) => Number(v.toFixed(4))),
  };
}
for (const [name, args] of [
  ["asphalt-color", ["-q", "87", "-m", "6"]],
  ["asphalt-normal", ["-lossless", "-z", "6"]],
  ["asphalt-rough", ["-lossless", "-z", "6"]],
  ["ground-detail", ["-q", "89", "-m", "6"]],
]) {
  const file = name + ".webp";
  const path = join(target, file);
  execFileSync(process.env.CWEBP || "cwebp", [
    "-quiet",
    ...args,
    join(source, name + ".png"),
    "-o",
    path,
  ]);
  const data = await readFile(path);
  if (data.length > 300 * 1024) throw Error(file + " exceeds 300 KiB.");
  maps[name] = {
    file,
    bytes: data.length,
    width: 512,
    height: 512,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}
await writeFile(
  join(target, "manifest.json"),
  JSON.stringify(
    {
      schema_version: 1,
      source: "apps/web/scripts/blender/build_street_studio.py",
      blender_version: blenderVersion,
      assets,
      maps,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  Object.fromEntries(
    Object.entries(assets).map(([name, a]) => [
      name,
      [a.triangles, a.primitives, a.bytes],
    ]),
  ),
);
