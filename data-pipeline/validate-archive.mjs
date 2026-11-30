// Read-only acceptance checks for the shipped Ann Arbor release, including tile-only buildings.
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

const db = new DatabaseSync(
  process.argv[2] ??
    new URL("../apps/web/map-data/ann-arbor.mbtiles", import.meta.url),
  { readOnly: true },
);
const manifest = JSON.parse(
  db.prepare("SELECT manifest FROM city_metadata").get().manifest,
);
const report = {
  builtOn: manifest.built_on,
  osmSnapshot: manifest.osm_timestamp,
  integrity: db.prepare("PRAGMA quick_check").get().quick_check,
  objectCount: 0,
  bySource: {},
  byGeometry: {},
  missingName: 0,
  tiles: 0,
  tileBuildingIds: 0,
  errors: {},
  warnings: {},
  examples: {},
};
function count(bag, key) {
  bag[key] = (bag[key] ?? 0) + 1;
}
function issue(severity, key, id) {
  count(report[severity], key);
  const sample = (report.examples[key] ??= []);
  if (sample.length < 3) sample.push(id);
}
function validPosition(p) {
  return (
    Array.isArray(p) &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90
  );
}
// Geometry connectivity is a diagnostic. Exact shared vertices do not encode
// turn restrictions, permitted directions or grade-separated crossings.
const parent = new Map();
const vertices = new Map();
const laneCoverage = { drivingWays: 0, taggedLaneCounts: 0 };
function root(id) {
  while (parent.get(id) !== id) {
    parent.set(id, parent.get(parent.get(id)));
    id = parent.get(id);
  }
  return id;
}
function addDrivingWay(id, coordinates, tags) {
  laneCoverage.drivingWays++;
  if (typeof tags.lanes === "string" && /^[1-9]\d*$/.test(tags.lanes))
    laneCoverage.taggedLaneCounts++;
  parent.set(id, id);
  for (const [lon, lat] of coordinates) {
    const key = lon + "," + lat;
    const previous = vertices.get(key);
    if (previous !== undefined) parent.set(root(id), root(previous));
    else vertices.set(key, id);
  }
}
const counts = {},
  ids = new Set();
for (const row of db
  .prepare("SELECT id,class,subclass,feature FROM objects")
  .iterate()) {
  report.objectCount++;
  const { id } = row;
  if (!id || ids.has(id)) issue("errors", "missingOrDuplicateId", id);
  ids.add(id);
  try {
    const feature = JSON.parse(row.feature),
      p = feature.properties,
      g = feature.geometry;
    if (
      feature.type !== "Feature" ||
      p.id !== id ||
      p.class !== row.class ||
      p.subclass !== row.subclass
    )
      issue("errors", "catalogAttributeMismatch", id);
    if (!manifest.sources.includes(p.source))
      issue("errors", "unregisteredSource", id);
    if (!p.name) report.missingName++;
    count(report.bySource, p.source);
    count(counts, p.class);
    count(report.byGeometry, g.type);
    if (g.type === "Point") {
      if (!validPosition(g.coordinates)) issue("errors", "invalidPosition", id);
    } else if (g.type === "LineString") {
      if (
        !Array.isArray(g.coordinates) ||
        g.coordinates.length < 2 ||
        !g.coordinates.every(validPosition)
      )
        issue("errors", "invalidLine", id);
      else if (
        g.coordinates.every(
          ([x, y]) => x === g.coordinates[0][0] && y === g.coordinates[0][1],
        )
      )
        issue("warnings", "zeroLengthSourceLine", id);
      else if (p.drive)
        addDrivingWay(
          id,
          g.coordinates,
          typeof p.tags === "string" ? JSON.parse(p.tags) : (p.tags ?? {}),
        );
    } else issue("errors", "unexpectedCatalogGeometry", id);
  } catch {
    issue("errors", "unreadableFeature", id);
  }
}
const components = {};
for (const id of parent.keys()) count(components, root(id));
const sizes = Object.values(components);
report.roadGeometry = {
  ...laneCoverage,
  sharedVertexComponents: sizes.length,
  largestComponentWays: sizes.reduce((a, b) => Math.max(a, b), 0),
  singleWayComponents: sizes.filter((size) => size === 1).length,
  method:
    "Undirected connections using exact shared WGS 84 vertices. Includes boundary and isolated ways. Legal route topology requires node identities and turn restrictions.",
};
const buildings = new Set();
for (const row of db
  .prepare("SELECT zoom_level,tile_column,tile_row,tile_data FROM tiles")
  .iterate()) {
  report.tiles++;
  const key = [row.zoom_level, row.tile_column, row.tile_row].join("/");
  try {
    const layer = new VectorTile(new PbfReader(gunzipSync(row.tile_data)))
      .layers.objects;
    if (!layer) {
      issue("errors", "missingTileLayer", key);
      continue;
    }
    for (let i = 0; i < layer.length; i++) {
      const item = layer.feature(i);
      if (row.zoom_level !== 16 || item.properties.class !== "buildings")
        continue;
      const id = item.properties.id;
      if (!id || item.type !== 3) {
        issue("errors", "invalidBuildingFeature", key);
        continue;
      }
      buildings.add(id);
      for (const ring of item.loadGeometry()) {
        if (ring.length < 4 || !ring[0].equals(ring.at(-1)))
          issue("errors", "unclosedBuildingRing", id);
      }
    }
  } catch {
    issue("errors", "unreadableTile", key);
  }
}
counts.buildings = report.tileBuildingIds = buildings.size;
for (const [layer, expected] of Object.entries(manifest.counts))
  if (counts[layer] !== expected)
    issue("warnings", "releaseCountDifference", {
      layer,
      expected,
      actual: counts[layer] ?? 0,
    });
db.close();
console.log(JSON.stringify(report, null, 2));
if (report.integrity !== "ok" || Object.keys(report.errors).length)
  process.exitCode = 1;
