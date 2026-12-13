import type { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { VectorTile, type VectorTileFeature } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { bbox } from "@turf/turf";
import {
  assemble,
  type Fragment,
} from "../../features/realworld/tile-fragments";
import {
  tileBounds,
  tilesFor,
  type Bounds,
  type WorldFeature,
} from "../../features/realworld/geo";
import { inspectionKeys } from "../../features/realworld/street-inventory";
import { archiveScenePoints } from "./archive-scene-points";

const extra = new Set(inspectionKeys);
const general = new Set([
  "ground",
  "greenery",
  "places",
  "buildings",
  "heritage",
]);

type SceneTile = {
  bounds: Bounds;
  bytes: number;
  items: {
    feature: VectorTileFeature;
    geometry?: { record: WorldFeature; bounds: Bounds };
  }[];
};

// Keep a bounded working set for neighboring windows over the read-only archive.
// Weight retained tile bytes conservatively for the decoded feature objects.
const tileBudget = 64 * 1024 * 1024;
const maxTiles = 128;
const maxAdmissionWindowTiles = 64;
const tileCaches = new WeakMap<
  DatabaseSync,
  { tiles: Map<string, SceneTile>; bytes: number }
>();

function readSceneTile(
  db: DatabaseSync,
  readTile: ReturnType<DatabaseSync["prepare"]>,
  z: number,
  x: number,
  y: number,
  admit: boolean,
) {
  let cache = tileCaches.get(db);
  if (!cache) {
    cache = { tiles: new Map(), bytes: 0 };
    tileCaches.set(db, cache);
  }
  const key = `${z}/${x}/${y}`;
  const hit = cache.tiles.get(key);
  if (hit) {
    cache.tiles.delete(key);
    cache.tiles.set(key, hit);
    return hit;
  }
  const cell = readTile.get(z, x, 2 ** z - 1 - y);
  const source = cell ? gunzipSync(cell.tile_data as Uint8Array) : undefined;
  const layer = source
    ? new VectorTile(new PbfReader(source)).layers.objects
    : undefined;
  const tile: SceneTile = {
    bounds: tileBounds([z, x, y]),
    bytes: (source?.byteLength ?? 0) * 12 + 256,
    items: [],
  };
  if (layer) {
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      const { id, class: category, subclass } = feature.properties;
      if (
        id &&
        typeof category === "string" &&
        (general.has(category) || extra.has(category + "/" + subclass))
      )
        tile.items.push({ feature });
    }
  }
  if (!admit || tile.bytes > tileBudget) return tile;
  while (
    cache.tiles.size >= maxTiles ||
    cache.bytes + tile.bytes > tileBudget
  ) {
    const first = cache.tiles.entries().next().value!;
    cache.tiles.delete(first[0]);
    cache.bytes -= first[1].bytes;
  }
  cache.tiles.set(key, tile);
  cache.bytes += tile.bytes;
  return tile;
}

function sceneBudget(records: WorldFeature[], limit: number, bounds: Bounds) {
  if (records.length <= limit) return records;
  // Preserve navigation and collision geometry first. Rotate through remaining
  // categories so dense street trees or thousands of entrances cannot starve the others.
  const lon = (bounds[0] + bounds[2]) / 2,
    lat = (bounds[1] + bounds[3]) / 2;
  const paths: WorldFeature[] = [];
  const mandatory: WorldFeature[] = [];
  const groups = new Map<string, WorldFeature[]>();
  for (const row of records) {
    const p = row.properties;
    if (p.drive || p.class === "buildings") mandatory.push(row);
    else {
      if (
        bounds[2] - bounds[0] > 0.025 &&
        p.class === "ground" &&
        /^(sidewalk|footway|pedestrian|crossing|path|cycleway)$/.test(
          p.subclass ?? "",
        )
      ) {
        const [w, s, e, n] = row.bbox ?? bbox(row);
        if (
          w <= lon + 0.0048 &&
          e >= lon - 0.0048 &&
          s <= lat + 0.0036 &&
          n >= lat - 0.0036
        ) {
          paths.push(row);
          continue;
        }
      }
      const key = p.subclass === "tree" ? "trees" : (p.class ?? "unknown");
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
  }
  if (mandatory.length > limit) {
    // Keep the original order when all mandatory geometry fits the window.
    const roads = mandatory
      .filter((row) => row.properties.drive)
      .slice(0, limit);
    for (const row of mandatory) {
      if (roads.length >= limit) break;
      if (!row.properties.drive) roads.push(row);
    }
    return roads;
  }
  const output = mandatory.concat(paths.slice(0, limit - mandatory.length));
  // Sample the whole group instead of retaining one end of its archive order.
  const counts = new Map<string, number>();
  let slots = limit - output.length;
  for (let rank = 0; slots > 0; rank++)
    for (const [key, values] of groups) {
      if (slots && rank < values.length) {
        counts.set(key, rank + 1);
        slots--;
      }
    }
  for (const [key, count] of counts) {
    const values = groups.get(key)!;
    for (let i = 0; i < count; i++)
      output.push(values[Math.floor(((i + 0.5) * values.length) / count)]);
  }
  return output;
}

/** The search table stores representative points for many shapes. Use released
 * vector geometry for those records, while retaining full-resolution indexed roads. */
export function archiveWorldFeatures(
  db: DatabaseSync,
  bounds: Bounds,
  limit: number,
) {
  const [west, south, east, north] = bounds;
  const rows = db
    .prepare(
      `SELECT o.feature FROM object_bounds b JOIN objects o ON o.rowid=b.id
    WHERE b.minx <= ? AND b.maxx >= ? AND b.miny <= ? AND b.maxy >= ?
    AND (o.class='ground' OR o.class='traffic') AND json_valid(o.feature) ORDER BY o.id LIMIT ?`,
    )
    .all(east, west, north, south, limit + 1);
  const output = new Map<string, WorldFeature>();
  const exact = new Set<string>();
  for (const row of rows) {
    const feature = JSON.parse(String(row.feature)) as WorldFeature;
    const id = feature?.properties?.id;
    if (id) {
      output.set(id, feature);
      exact.add(id);
    }
  }
  const points = archiveScenePoints(db, bounds, limit + 1);
  for (const point of points) {
    const id = point.properties.id;
    // OSM ways/relations can be represented by an off-shape search centroid.
    if (id && !exact.has(id) && !/^osm\/(way|relation)\//.test(id))
      output.set(id, point);
  }
  const fragments = new Map<string, Fragment[]>();
  const readTile = db.prepare(
    "SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?",
  );
  const tiles = tilesFor(bounds, 16);
  // A full-scene scan can exceed the tile budget on its own. It can reuse
  // cached tiles without replacing the working set for nearby windows.
  const admit = tiles.length <= maxAdmissionWindowTiles;
  for (const [z, x, y] of tiles) {
    const tile = readSceneTile(db, readTile, z, x, y, admit);
    for (const item of tile.items) {
      const p = item.feature.properties as WorldFeature["properties"];
      if (!p.id || exact.has(p.id)) continue;
      const original = output.get(p.id);
      if (item.feature.type === 1 && original) {
        output.set(p.id, {
          ...original,
          properties: { ...p, ...original.properties },
        });
        continue;
      }
      if (!item.geometry) {
        const record: WorldFeature = {
          ...item.feature.toGeoJSON(x, y, z),
          properties: p,
        };
        const [west, south, east, north] = bbox(record);
        item.geometry = { record, bounds: [west, south, east, north] };
      }
      const {
        record,
        bounds: [w, s, e, n],
      } = item.geometry;
      if (w > east || e < west || s > north || n < south) continue;
      if (item.feature.type === 1) {
        output.set(p.id, record);
        continue;
      }
      const parts = fragments.get(p.id) ?? [];
      parts.push({
        record,
        tile: tile.bounds,
        complete:
          w > tile.bounds[0] &&
          e < tile.bounds[2] &&
          s > tile.bounds[1] &&
          n < tile.bounds[3],
      });
      fragments.set(p.id, parts);
    }
  }
  let rejected = 0;
  for (const [id, parts] of fragments) {
    try {
      output.set(id, assemble(parts));
    } catch {
      rejected++;
      output.delete(id);
    }
  }
  const manifest = JSON.parse(
    String(db.prepare("SELECT manifest FROM city_metadata").get()?.manifest),
  );
  return {
    features: sceneBudget([...output.values()], limit, bounds),
    truncated:
      rows.length > limit || points.length > limit || output.size > limit,
    source: "ann-arbor-archive" as const,
    quality: { rejected, duplicates: 0 },
    sourceDates: manifest.osm_timestamp
      ? { osm: String(manifest.osm_timestamp) }
      : {},
  };
}
