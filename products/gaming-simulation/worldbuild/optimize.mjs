import { NodeIO } from "@gltf-transform/core";
import {
  dedup,
  normals,
  tangents,
  prune,
  reorder,
  simplifyPrimitive,
  weld,
} from "@gltf-transform/functions";
import {
  MeshoptEncoder,
  MeshoptSimplifier,
  MeshoptTangents,
} from "meshoptimizer";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const root = join(
  process.env.SHERPAI_GAME_DATA ||
    join(homedir(), "Library/Application Support/SherpAI/Gaming Simulation"),
  "ann-arbor",
);
const manifest = JSON.parse(await readFile(join(root, "world-build.json"), "utf8"));
const io = new NodeIO();
await Promise.all([
  MeshoptEncoder.ready,
  MeshoptSimplifier.ready,
  MeshoptTangents.ready,
]);
await mkdir(join(root, "optimized"), { recursive: true });
function triangles(doc) {
  return doc
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .reduce((sum, primitive) => sum + primitive.getIndices().getCount() / 3, 0);
}
async function finish(doc) {
  await doc.transform(
    normals(),
    tangents({
      generateTangents: (p, n, uv) =>
        MeshoptTangents.generateTangents(null, p, 3, n, 3, uv, 2, [
          "Compatible",
        ]),
    }),
    weld(),
    dedup(),
    reorder({ encoder: MeshoptEncoder }),
  );
}
const report = {};
for (const [key, chunk] of Object.entries(manifest.chunks)) {
  const source = join(root, "chunks", chunk.file);
  const doc = await io.read(source);
  const original = triangles(doc);
  await finish(doc);
  const near = join(root, "optimized", key + ".glb");
  const far = join(root, "optimized", key + "-far.glb");
  await io.write(near, doc);
  const distant = await io.read(source);
  await distant.transform(weld());
  // Asphalt and decals share the exact same triangulation at both distances.
  // Independent simplification causes small changes of grade to bury the paint.
  for (const mesh of distant.getRoot().listMeshes()) {
    const name = mesh.getName();
    if (["asphalt", "paint", "lane_dash", "crosswalk"].includes(name)) continue;
    for (const primitive of mesh.listPrimitives()) {
      simplifyPrimitive(primitive, {
        simplifier: MeshoptSimplifier,
        ratio: name === "ground" ? 0.36 : 0.55,
        error: 0.002,
        lockBorder: true,
      });
    }
  }
  await distant.transform(prune());
  await finish(distant);
  await io.write(far, distant);
  report[key] = {
    originalTriangles: original,
    farTriangles: triangles(distant),
    sourceBytes: chunk.bytes,
    nearBytes: (await stat(near)).size,
    farBytes: (await stat(far)).size,
  };
}
await writeFile(
  join(root, "optimization.json"),
  JSON.stringify(report, null, 2),
);
