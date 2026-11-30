import type { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { VectorTile } from "@mapbox/vector-tile";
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
function sceneBudget(records: WorldFeature[], limit: number) {
  if (records.length <= limit) return records;
  // Preserve navigation and collision geometry first. Rotate through remaining
  // categories so dense street trees or thousands of entrances cannot starve the others.
  const mandatory: WorldFeature[] = [];
  const groups = new Map<string, WorldFeature[]>();
  for (const row of records) {
    const p = row.properties;
    if (p.class === "buildings" || p.drive) mandatory.push(row);
    else {
      const key = p.subclass === "tree" ? "trees" : (p.class ?? "unknown");
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
  }
  const output = mandatory.slice(0, limit);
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
  for (const [z, x, y] of tilesFor(bounds, 16)) {
    const cell = readTile.get(z, x, 2 ** z - 1 - y);
    if (!cell) continue;
    const bytes = gunzipSync(cell.tile_data as Uint8Array);
    const layer = new VectorTile(new PbfReader(bytes)).layers.objects;
    if (!layer) continue;
    const tile = tileBounds([z, x, y]);
    for (let i = 0; i < layer.length; i++) {
      const item = layer.feature(i),
        p = item.properties as WorldFeature["properties"];
      if (
        !p.id ||
        !p.class ||
        exact.has(p.id) ||
        (!general.has(p.class) && !extra.has(p.class + "/" + p.subclass))
      )
        continue;
      const original = output.get(p.id);
      if (item.type === 1 && original) {
        original.properties = { ...p, ...original.properties };
        continue;
      }
      const record: WorldFeature = {
        ...item.toGeoJSON(x, y, z),
        properties: p,
      };
      const [w, s, e, n] = bbox(record);
      if (w > east || e < west || s > north || n < south) continue;
      if (item.type === 1) {
        output.set(p.id, record);
        continue;
      }
      const parts = fragments.get(p.id) ?? [];
      parts.push({
        record,
        tile,
        complete: w > tile[0] && e < tile[2] && s > tile[1] && n < tile[3],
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
    features: sceneBudget([...output.values()], limit),
    truncated:
      rows.length > limit || points.length > limit || output.size > limit,
    source: "ann-arbor-archive" as const,
    quality: { rejected, duplicates: 0 },
    sourceDates: manifest.osm_timestamp
      ? { osm: String(manifest.osm_timestamp) }
      : {},
  };
}
