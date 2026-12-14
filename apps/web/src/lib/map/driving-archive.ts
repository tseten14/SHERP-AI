import "server-only";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readCityArchive } from "./city-store";

// Optional full snapshot from map-data-refresh run 47930419900. Keep the
// general map, PostGIS and their pinned releases independent of Driving.
const directory = join(process.cwd(), "map-data");
const update = join(directory, "ann-arbor-driving-2026-12-07.mbtiles");
export const hasDrivingUpdate = existsSync(update);
export const drivingRevision = hasDrivingUpdate
  ? "9742132ba08d2ffe59f08ddb0255843ae3fff71f122dd4c790455a5d96e3375a"
  : "47367b58ca079b91297e2db258665e85b125cea396f90f8da69bcc9d2ccd380d";

async function openArchive() {
  const path = hasDrivingUpdate ? update : join(directory, "ann-arbor.mbtiles");
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  if (hash.digest("hex") !== drivingRevision)
    throw Error("Archive revision mismatch");
  const db = hasDrivingUpdate
    ? new DatabaseSync(path, { readOnly: true })
    : readCityArchive();
  return {
    db,
    revision: drivingRevision,
    bytes,
    date: hasDrivingUpdate ? "2026-12-07" : "2026-11-23",
  };
}

// Share one checksum pass across concurrent scene requests and allow a retry on failure.
let opening: ReturnType<typeof openArchive> | undefined;
export function drivingArchive() {
  return (opening ??= openArchive().catch((error) => {
    opening = undefined;
    throw error;
  }));
}
