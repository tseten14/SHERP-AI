import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import sharp from "sharp";
import { fleet } from "../src/features/realworld/population.ts";

const root = fileURLToPath(
  new URL("../public/realworld/mobility/", import.meta.url),
);
const json = async (name) =>
  JSON.parse(await readFile(resolve(root, name), "utf8"));
const sources = await json("sources.json"),
  distance = await json("distance.gltf");
function triangles(file, mesh) {
  return mesh.primitives.reduce(
    (sum, p) =>
      sum + file.accessors[p.indices ?? p.attributes.POSITION].count / 3,
    0,
  );
}
const assets = {};
for (const [id, source] of Object.entries(sources)) {
  const gltf = await json(id + "/model.gltf");
  const images = await Promise.all(
    (gltf.images ?? []).map(async (image) => {
      const { width, height } = await sharp(
        resolve(root, id, image.uri),
      ).metadata();
      return { file: image.uri, width, height };
    }),
  );
  const far = distance.meshes.find((mesh) => mesh.name === id);
  const dimensions = id === "box-truck" ? [8, 2.45, 3.52] : fleet[id];
  assets[id] = {
    classification: id,
    source: source.url,
    sha256: source.sha256,
    creator: source.playerOnly ? "SherpAI derivative of Tevy source" : "Tevy",
    license: "CC0-1.0",
    profileMeters: dimensions
      ? { length: dimensions[0], width: dimensions[1], height: dimensions[2] }
      : { standingHeight: 1.73 },
    nearTriangles: gltf.nodes
      .filter((n) => n.mesh != null)
      .reduce((sum, n) => sum + triangles(gltf, gltf.meshes[n.mesh]), 0),
    farTriangles: far ? triangles(distance, far) : null,
    materials: gltf.materials?.length ?? 0,
    textures: images,
    animation: source.rigged
      ? (gltf.animations ?? []).map((c) => c.name)
      : gltf.nodes
          .filter((n) => n.name?.startsWith("wheel_") || n.name === "trailer")
          .map((n) => n.name),
    collision: source.rigged
      ? "Pedestrian radius"
      : id === "semi"
        ? "Separate swept tractor and trailer envelopes"
        : "Class-scaled vehicle envelope",
  };
}
await writeFile(
  resolve(root, "asset-manifest.json"),
  JSON.stringify(assets, null, 2) + "\n",
);
