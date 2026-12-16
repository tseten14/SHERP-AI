import { NodeIO } from "@gltf-transform/core";
import {
  dedup,
  normals,
  tangents,
  prune,
  reorder,
  simplify,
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
  await distant.transform(
    weld(),
    simplify({
      simplifier: MeshoptSimplifier,
      ratio: 0.55,
      error: 0.002,
      lockBorder: true,
    }),
    prune(),
  );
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
