import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";
import { gunzipSync } from "node:zlib";
import type { Feature } from "geojson";

// City tiles, search and the catalog use PostGIS when configured. Otherwise
// they share a read-only MBTiles handle. The driving inventory has its own
// fallback on query failure in realworld-store.ts.
const databaseUrl = process.env.MAP_DATABASE_URL;
export const database = databaseUrl
  ? postgres(databaseUrl, { max: 3, connect_timeout: 5 })
  : null;
let archive: DatabaseSync | undefined;
function snapshot() {
  if (archive) return archive;
  const path = [
    join(process.cwd(), "map-data/ann-arbor.mbtiles"),
    join(process.cwd(), "apps/web/map-data/ann-arbor.mbtiles"),
  ].find(existsSync);
  if (!path) throw Error("Ann Arbor object archive is missing.");
  return (archive = new DatabaseSync(path, { readOnly: true }));
}

export { snapshot as readCityArchive };

export async function cityTile(z: number, x: number, y: number) {
  if (database) {
    const [row] = await database<
      { tile: Buffer }[]
    >`SELECT city_objects_mvt(${z}, ${x}, ${y}) AS tile`;
    return row.tile;
  }
  // MBTiles counts rows from the south. Web tile URLs count from the north.
  const row = snapshot()
    .prepare(
      "SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?",
    )
    .get(z, x, 2 ** z - 1 - y);
  return row ? gunzipSync(row.tile_data as Uint8Array) : new Uint8Array();
}

export async function cityCatalog() {
  if (database) {
    const [row] = await database<
      { manifest: { storage?: string; sources?: string[] } }[]
    >`SELECT manifest FROM map_catalog WHERE id=1`;
    const manifest = row?.manifest;
    if (manifest?.storage !== "local-postgis") return manifest;
    const [release] = await database<{ id: string }[]>`
      SELECT r.id FROM ann_arbor.local_release r
      WHERE EXISTS (
        SELECT 1 FROM ann_arbor.buildings b WHERE b.revision=r.id
          AND b.properties->>'height_basis'='Estimated from USGS lidar'
      )
    `;
    return release
      ? {
          ...manifest,
          height_release: release.id,
          sources: [...new Set([...(manifest.sources ?? []), "usgs_3dep"])],
        }
      : manifest;
  }
  return JSON.parse(
    String(
      snapshot().prepare("SELECT manifest FROM city_metadata").get()?.manifest,
    ),
  );
}

export async function findCityObjects(q: string) {
  const query = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
  if (database) {
    const rows = await database<{ feature: Feature }[]>`
      SELECT jsonb_build_object('type','Feature','geometry',ST_AsGeoJSON(ST_PointOnSurface(geom))::jsonb,
       'properties',properties || jsonb_build_object('verified',verified,'confidence',confidence)) AS feature
      FROM map_objects WHERE class <> 'buildings'
        AND lower(concat_ws(' ',name,brand,replace(subclass,'_',' '))) LIKE ${query}
      ORDER BY CASE WHEN lower(name)=${q} THEN 0 WHEN name<>'' THEN 1 ELSE 2 END,name,id LIMIT 30`;
    return rows.map((r) => r.feature);
  }
  return snapshot()
    .prepare(
      `
    SELECT feature FROM objects WHERE class <> 'buildings'
      AND searchable LIKE ? ESCAPE '\\'
    ORDER BY CASE WHEN lower(name)=? THEN 0 WHEN name<>'' THEN 1 ELSE 2 END,name,id LIMIT 30
  `,
    )
    .all(query, q)
    .map((row) => JSON.parse(String(row.feature)) as Feature);
}

export async function cityRoadAttributes(
  bounds: [number, number, number, number],
) {
  const [west, south, east, north] = bounds;
  if (database) {
    const rows = await database<{ feature: Feature }[]>`
      SELECT jsonb_build_object('type','Feature','geometry',ST_AsGeoJSON(geom)::jsonb,'properties',properties) AS feature
        FROM map_objects WHERE geom && ST_MakeEnvelope(${west},${south},${east},${north},4326)
          AND (class='traffic' OR properties->>'drive'='true')
        ORDER BY id LIMIT 8501`;
    return rows.map((r) => r.feature);
  }
  return snapshot()
    .prepare(
      `
    SELECT o.feature FROM object_bounds b JOIN objects o ON o.rowid=b.id
    WHERE b.minx <= ? AND b.maxx >= ? AND b.miny <= ? AND b.maxy >= ?
      AND (o.drive=1 OR o.class='traffic')
    ORDER BY o.id LIMIT 8501
  `,
    )
    .all(east, west, north, south)
    .map((row) => JSON.parse(String(row.feature)) as Feature);
}
