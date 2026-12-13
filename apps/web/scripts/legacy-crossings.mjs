// Reproduce the compatibility table from the same ODbL snapshot as detail2.
// The searchable objects table has point summaries only. Read way tags at z16.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { crossingControl } from "../src/features/realworld/crossing-control.ts";

const archive = new URL("../map-data/ann-arbor.mbtiles", import.meta.url);
const output = new URL(
  "../src/features/realworld/legacy-crossings.json",
  import.meta.url,
);
const hash = createHash("sha256");
for await (const chunk of createReadStream(archive)) hash.update(chunk);
const revision = hash.digest("hex");
if (
  revision !==
  "47367b58ca079b91297e2db258665e85b125cea396f90f8da69bcc9d2ccd380d"
)
  throw Error("The original detail2 archive is required.");

const db = new DatabaseSync(archive, { readOnly: true });
const controls = new Map();
try {
  for (const row of db
    .prepare("SELECT tile_data FROM tiles WHERE zoom_level=16")
    .iterate()) {
    const layer = new VectorTile(new PbfReader(gunzipSync(row.tile_data)))
      .layers.objects;
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const p = layer.feature(i).properties;
      if (p.class !== "ground" || p.subclass !== "crossing") continue;
      const signal = crossingControl(JSON.parse(p.tags || "{}"));
      if (signal === undefined) continue;
      if (!/^osm\/way\/\d+$/.test(p.id)) throw Error("Unexpected crossing ID");
      const id = Number(p.id.slice(8));
      if (
        !Number.isSafeInteger(id) ||
        (controls.has(id) && controls.get(id) !== signal)
      )
        throw Error("Invalid or inconsistent crossing ID");
      controls.set(id, signal);
    }
  }
} finally {
  db.close();
}
const ways = [...controls.keys()].sort((a, b) => a - b);
const data =
  JSON.stringify({
    source: "© OpenStreetMap contributors (ODbL)",
    revision: revision.slice(0, 16) + "-detail2",
    controlled: ways.filter((id) => controls.get(id)),
    uncontrolled: ways.filter((id) => !controls.get(id)),
  }) + "\n";
if (process.argv.includes("--check")) {
  if ((await readFile(output, "utf8")) !== data)
    throw Error("Crossing table differs from the archive.");
} else await writeFile(output, data);
console.log("Verified", controls.size, "unique crossing controls");
