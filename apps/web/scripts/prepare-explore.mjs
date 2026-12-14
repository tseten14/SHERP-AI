// The live tile server omits ground-level building parts to avoid doubled
// walls. Some campus wings exist only as parts. Fill those gaps once, off
// the render path, from the same ODbL Ann Arbor snapshot used for offline maps.
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import {
  bbox,
  booleanPointInPolygon,
  centerOfMass,
  featureCollection,
  point,
  union,
} from "@turf/turf";

const academic = new Set([
  "university",
  "school",
  "library",
  "college",
  "public",
  "civic",
]);
export function exploreFeatures(archive) {
  const db = new DatabaseSync(archive, { readOnly: true });
  const buildings = new Map();
  try {
    // Central Ann Arbor, plus a tile of padding for split footprints.
    const tiles = db.prepare(`SELECT tile_column, tile_row, tile_data FROM tiles
      WHERE zoom_level=16 AND tile_column BETWEEN 17517 AND 17527 AND tile_row BETWEEN 41269 AND 41281`);
    for (const { tile_column: x, tile_row, tile_data } of tiles.iterate()) {
      const layer = new VectorTile(new PbfReader(gunzipSync(tile_data))).layers
        .objects;
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const raw = layer.feature(i);
        const p = raw.properties;
        if (p.class !== "buildings" || p.source !== "osm" || p.base_m > 0)
          continue;
        const fragments = buildings.get(p.id) ?? [];
        fragments.push(raw.toGeoJSON(x, 65535 - tile_row, 16));
        buildings.set(p.id, fragments);
      }
    }
  } finally {
    db.close();
  }
  const labels = [],
    parts = [],
    shells = [];
  for (const fragments of buildings.values()) {
    const p = fragments[0].properties;
    const part = JSON.parse(p.tags || "{}")["building:part"];
    const isPart = part && part !== "no";
    const label = academic.has(p.subclass) && p.name;
    if (!isPart && !p.outline_only) {
      for (const feature of fragments) shells.push([bbox(feature), feature]);
    }
    if (!label && !isPart) continue;
    const footprint =
      fragments.length === 1
        ? fragments[0]
        : union(featureCollection(fragments), { properties: p });
    if (!footprint) continue;
    const at = centerOfMass(footprint).geometry.coordinates;
    if (label) labels.push(point(at, p));
    if (isPart) parts.push([at, footprint]);
  }
  // Keep only wings with a separate center, never another roof on the
  // same shell. Test bounding boxes before polygon containment.
  const features = parts
    .filter(
      ([[x, y]]) =>
        !shells.some(
          ([[w, s, e, n], f]) =>
            x >= w &&
            x <= e &&
            y >= s &&
            y <= n &&
            booleanPointInPolygon([x, y], f),
        ),
    )
    .map(([, f]) => f);
  return featureCollection([...features, ...labels]);
}
