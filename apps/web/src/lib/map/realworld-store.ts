import "server-only";

import { type Bounds, type WorldFeature } from "@/features/realworld/geo";
import { database, readCityArchive } from "./city-store";

const limit = 22000;

export async function realWorldFeatures([west, south, east, north]: Bounds) {
  if (database) {
    const rows = await database<{ feature: WorldFeature }[]>`
      SELECT jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(geom)::jsonb,
        'properties', properties || jsonb_build_object('id', id, 'source', source,
        'class', class, 'subclass', subclass, 'name', name, 'tags', tags)) AS feature
      FROM map_objects_render
      WHERE geom && ST_MakeEnvelope(${west},${south},${east},${north},4326)
      AND (
        (class='buildings' AND (properties->>'outline_only') IS DISTINCT FROM 'true')
        OR class IN ('ground', 'greenery')
        OR (class='traffic' AND subclass IN ('traffic_signals', 'stop'))
        OR (class IN ('utilities', 'furniture') AND subclass='street_lamp')
        OR (class='transit' AND subclass='parking')
      )
      ORDER BY CASE WHEN subclass='tree' THEN 1 ELSE 0 END, id
      LIMIT ${limit + 1}
    `;
    return {
      features: rows.slice(0, limit).map((row) => row.feature),
      truncated: rows.length > limit,
      source: "local-postgis" as const,
    };
  }
  const rows = readCityArchive()
    .prepare(
      `
    SELECT o.feature FROM object_bounds b JOIN objects o ON o.rowid=b.id
    WHERE b.minx <= ? AND b.maxx >= ? AND b.miny <= ? AND b.maxy >= ?
      AND (
        (o.class='buildings' AND json_extract(o.feature,'$.properties.outline_only') IS NOT 1)
        OR o.class IN ('ground','greenery')
        OR (o.class='traffic' AND o.subclass IN ('traffic_signals','stop'))
        OR (o.class IN ('utilities','furniture') AND o.subclass='street_lamp')
        OR (o.class='transit' AND o.subclass='parking')
      )
    ORDER BY CASE WHEN o.subclass='tree' THEN 1 ELSE 0 END, o.id LIMIT ?
  `,
    )
    .all(east, west, north, south, limit + 1);
  return {
    features: rows
      .slice(0, limit)
      .map((row) => JSON.parse(String(row.feature)) as WorldFeature),
    truncated: rows.length > limit,
    source: "ann-arbor-archive" as const,
  };
}
