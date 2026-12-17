import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptSimplifier } from "meshoptimizer";
import { dequantize, simplify, weld } from "@gltf-transform/functions";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
for (const model of ["sedan-detail", "suv", "pickup"]) {
  const source = new URL(
    `../../../../apps/web/public/realworld/mobility/${model}/model.gltf`,
    import.meta.url,
  );
  const path =
    model === "sedan-detail" && process.argv[3]
      ? process.argv[3]
      : fileURLToPath(source);
  const doc = await io.read(path);
  await doc.transform(dequantize());
  await io.write(join(process.argv[2], model + ".glb"), doc);
  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.32, error: 0.007 }),
  );
  await io.write(join(process.argv[2], model + "-far.glb"), doc);
}
