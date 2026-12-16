import "./prepare-world.mjs";

// Serve MapLibre's matching ES module worker from the same origin as the page.
import { copyFile, mkdir } from "node:fs/promises";
const directory = new URL("../public/map-runtime/", import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(
  new URL(import.meta.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs")),
  new URL("worker.mjs", directory),
);

// The redistributable city snapshot is compressed in the checkout.
const { stat, rename, rm } = await import("node:fs/promises");
const { createReadStream, createWriteStream } = await import("node:fs");
const { createGunzip } = await import("node:zlib");
const { pipeline } = await import("node:stream/promises");
const packed = new URL("../map-data/ann-arbor.mbtiles.gz", import.meta.url);
const extracted = new URL("../map-data/ann-arbor.mbtiles", import.meta.url);
const packedInfo = await stat(packed).catch(() => null);
const extractedInfo = await stat(extracted).catch(() => null);
if (
  packedInfo &&
  (!extractedInfo || packedInfo.mtimeMs > extractedInfo.mtimeMs)
) {
  // A running map reader must see a complete SQLite file. Expand alongside
  // the destination so rename can publish the finished snapshot atomically.
  const temporary = new URL(
    `../map-data/ann-arbor-${process.pid}.tmp`,
    import.meta.url,
  );
  try {
    await pipeline(
      createReadStream(packed),
      createGunzip(),
      createWriteStream(temporary),
    );
    await rename(temporary, extracted);
  } finally {
    await rm(temporary, { force: true });
  }
}

// Serve a small supplement with a single label anchor per academic building.
if (packedInfo || extractedInfo) {
  const { exploreFeatures } = await import("./prepare-explore.mjs");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(
    new URL("campus.geojson", directory),
    JSON.stringify(exploreFeatures(extracted)),
  );
}
