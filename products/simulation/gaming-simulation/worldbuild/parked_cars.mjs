// Convert the local articulated source models into static, meter-scale parking props.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dequantize,
  flatten,
  join as joinMeshes,
  prune,
} from "@gltf-transform/functions";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root =
  process.env.SHERPAI_GAME_DATA ??
  join(homedir(), "Library/Application Support/SherpAI/Gaming Simulation");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const kind of ["sedan", "hatchback"]) {
  const model = kind === "sedan" ? "sedan-detail" : kind;
  const source = new URL(
    "../../../../apps/web/public/realworld/mobility/" + model + "/model.gltf",
    import.meta.url,
  );
  const doc = await io.read(fileURLToPath(source));
  await doc.transform(dequantize(), flatten(), joinMeshes(), prune());
  await io.write(join(root, "ann-arbor/art/street-pass", kind + ".glb"), doc);
}
