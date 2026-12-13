import "server-only";
import { bridgeReferencePoints } from "./bridge-inventory";
import type { Bounds, WorldFeature } from "@/features/realworld/geo";
import { inspectionKeys } from "@/features/realworld/street-inventory";
import { database, readCityArchive } from "./city-store";
import { archiveWorldFeatures } from "./archive-world";

export async function realWorldFeatures(bounds: Bounds, limit = 22000) {
  const bridges = bridgeReferencePoints(bounds);
  const remaining = limit - bridges.length;
  const archive = () =>
    archiveWorldFeatures(readCityArchive(), bounds, remaining);
  const result = database
    ? await postgisInventory(database, bounds, remaining).catch(archive)
    : archive();
  return {
    ...result,
    features: [...result.features, ...bridges],
    sourceDates: { ...result.sourceDates, fhwa_nbi: "2025 annual inventory" },
  };
}

async function postgisInventory(
  connection: NonNullable<typeof database>,
  bounds: Bounds,
  remaining: number,
) {
  const [west, south, east, north] = bounds;
  // The 2 km window often exceeds the inventory budget. Complete the nearby
  // walking network before sampling distant details from each category.
  const lon = (west + east) / 2,
    lat = (south + north) / 2;
  const [rows, manifest] = await Promise.all([
    connection<
      { feature: WorldFeature }[]
    >`SELECT jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(geom)::jsonb,
      'properties', COALESCE(properties,'{}'::jsonb) || jsonb_build_object('id', id, 'source', source,
      'class', class, 'subclass', subclass, 'name', name, 'tags', tags, 'source_refs', source_refs)) AS feature
    FROM map_objects_render
    WHERE ST_Intersects(geom, ST_MakeEnvelope(${west},${south},${east},${north},4326))
    AND (
      (class='buildings' AND (name <> '' OR (properties->>'outline_only') IS DISTINCT FROM 'true'))
      OR class IN ('ground', 'greenery', 'places', 'heritage')
      OR (class || '/' || subclass) = ANY(${inspectionKeys}::text[])
    )
    ORDER BY CASE WHEN properties->>'drive'='true' THEN 0 WHEN class='buildings' THEN 1
      WHEN ${east - west > 0.025} AND class='ground' AND subclass IN ('sidewalk','footway','pedestrian','crossing','path','cycleway')
        AND geom && ST_MakeEnvelope(${lon - 0.0048},${lat - 0.0036},${lon + 0.0048},${lat + 0.0036},4326)
      THEN 2 ELSE 3 END,
      ROW_NUMBER() OVER (PARTITION BY class,(subclass='tree') ORDER BY md5(id)), id LIMIT ${remaining + 1}`,
    connection<
      { snapshot: string | null }[]
    >`SELECT manifest->>'osm_timestamp' AS snapshot FROM map_catalog WHERE id=1`,
  ]);
  return {
    features: rows.slice(0, remaining).map((row) => row.feature),
    truncated: rows.length > remaining,
    source: "local-postgis" as const,
    sourceDates: manifest[0]?.snapshot ? { osm: manifest[0].snapshot } : {},
  };
}
