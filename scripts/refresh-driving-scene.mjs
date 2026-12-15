import ts from "typescript";
// Rebuild render data from a matching installed pack, without a network or
// changing the original. Run from the checkout root with Node 22.15+.
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  openAsBlob,
  readFileSync,
} from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const radius = Number(process.argv[2]);
const output = process.argv[3];
if (![2000, 5000].includes(radius) || !output || existsSync(output))
  throw Error(
    "Pass 2000 or 5000 and a new output filename. Keep the original pack.",
  );
const web = "apps/web",
  data = join(web, "map-data");
const update = join(data, "ann-arbor-driving-2026-12-07.mbtiles");
const archive = existsSync(update) ? update : join(data, "ann-arbor.mbtiles");
const hash = createHash("sha256");
for await (const chunk of createReadStream(archive)) hash.update(chunk);
const revision = hash.digest("hex");

// The app uses bundler resolution and extensionless TypeScript imports.
// Limit the loader to project sources and static JSON imported from them.
registerHooks({
  resolve(id, ctx, next) {
    if (!ctx.parentURL?.includes("/apps/web/src/") || !id.startsWith("."))
      return next(id, ctx);
    return next(id.endsWith(".json") ? id : id + ".ts", ctx);
  },
  load(url, ctx, next) {
    if (!url.includes("/apps/web/") || !/\.(ts|json)$/.test(url))
      return next(url, ctx);
    const text = readFileSync(fileURLToPath(url), "utf8");
    return {
      format: "module",
      shortCircuit: true,
      source: url.endsWith(".json")
        ? "export default " + text
        : ts.transpileModule(text, {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.ESNext,
            },
          }).outputText,
    };
  },
});
const rw = "../apps/web/src/features/realworld/";
const { decodeDetail, encodeDetail, detailFile, detailCenter } = await import(
  rw + "detail-scene.ts"
);
const { archiveWorldFeatures } =
  await import("../apps/web/src/lib/map/archive-world.ts");
const { bridgeReferencePoints } =
  await import("../apps/web/src/lib/map/bridge-inventory.ts");
const { frame } = await import(rw + "geo.ts");
const { normalizeInventory } = await import(rw + "validate-inventory.ts");
const { withBuildingEvidence } = await import(rw + "building-evidence.ts");
const { geometry } = await import(rw + "geometry.ts");
const { prepareRenderMesh, batchStaticMeshes } = await import(
  rw + "mesh-upload.ts"
);
const { settleRoadWear } = await import(rw + "road-wear.ts");
const { surfaceAt } = await import(rw + "terrain.ts");

const source = await openAsBlob(join(data, detailFile(radius)));
const world = await decodeDetail(source, undefined, radius, revision);
if (world.renderRevision !== undefined)
  throw Error("Already preprocessed. Refresh from the original scene file.");
if (
  world.truncated ||
  world.missing ||
  world.originElevation === null ||
  world.center.some((v, i) => v !== detailCenter[i])
)
  throw Error("Need a complete central scene.");
const bounds = frame(detailCenter).bounds(radius);
function inventory() {
  const db = new DatabaseSync(archive, { readOnly: true });
  try {
    const result = archiveWorldFeatures(
      db,
      bounds,
      radius === 5000 ? 250000 : 64000,
    );
    if (result.truncated) throw Error("Incomplete street inventory");
    const features = normalizeInventory(
      [...result.features, ...bridgeReferencePoints(bounds)],
      { rejected: 0, duplicates: 0 },
    );
    return withBuildingEvidence(
      features,
      JSON.parse(
        readFileSync(
          join(web, "public/realworld/capture/building-evidence.json"),
          "utf8",
        ),
      ),
    );
  } finally {
    db.close();
  }
}
const oldGrid = world.grid;
const result = geometry(
  detailCenter,
  radius,
  inventory(),
  (x, z) => surfaceAt(oldGrid, x, z),
  true,
  true,
);
// Check geographic identity before reusing the measured buildings and DEM.
// Browser and Node trig can differ below survey precision.
function same(a, b) {
  return (
    JSON.stringify(a, (_, v) =>
      typeof v === "number" ? Math.round(v * 1e5) : v,
    ) ===
    JSON.stringify(b, (_, v) =>
      typeof v === "number" ? Math.round(v * 1e5) : v,
    )
  );
}
if (
  result.roads.length !== world.roads.length ||
  result.grid.steps !== oldGrid.steps ||
  result.roads.some(
    (road, i) =>
      road.id !== world.roads[i].id ||
      road.width !== world.roads[i].width ||
      !same(road.points, world.roads[i].points),
  )
)
  throw Error("Street graph changed. Prepare a new scene before refreshing.");
// Keep original surveyed roof and wall meshes, height estimates, signals,
// barriers, objects and colliders. Only rebuild street surfaces and lanes.
const surfaces = new Set([
  "road",
  "road-concrete",
  "concrete",
  "pavers",
  "gravel",
  "brick-paving",
  "path",
  "marking",
]);
world.meshes = world.meshes
  .filter((m) => !surfaces.has(m.kind))
  .concat(
    result.meshes.filter((m) => surfaces.has(m.kind)).map(prepareRenderMesh),
  );
// Mark the regenerated pavement as current even when the donor pack
// predates the legacy repair. Re-clipping would split the baked batches.
world.pavementVersion = result.pavementVersion;
world.counts.pavedJunctions = result.counts.pavedJunctions;
world.roads = result.roads;
world.trees = result.trees;
world.counts.trees = world.trees.length;
const { TrafficNetwork } = await import(rw + "traffic-network.ts");
world.trafficLayout = new TrafficNetwork(
  world.roads,
  world.objects,
  world.parkingAreas,
  world.colliders.concat(world.barriers),
  (x, z) => surfaceAt(oldGrid, x, z),
).layout();
settleRoadWear(world.meshes, world.grid);
world.meshes = batchStaticMeshes(world.meshes, true);
world.renderRevision = 1;
const file = await encodeDetail(world);
await pipeline(file.stream(), createWriteStream(output, { flags: "wx" }));
const verified = await decodeDetail(
  await openAsBlob(output),
  undefined,
  radius,
  revision,
);
console.log(
  JSON.stringify({
    radius,
    revision,
    output,
    bytes: file.size,
    batches: verified.meshes.length,
    ...verified.counts,
  }),
);
