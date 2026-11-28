import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import postgres from "postgres";

const [, , revision, boundaryFile] = process.argv;
const url = process.env.MAP_PIPELINE_DATABASE_URL;
if (!url || !/^[a-f0-9]{24}$/.test(revision ?? "") || !boundaryFile)
  throw Error(
    "Usage: node --env-file=<env file> data-pipeline/coverage-counts.ts <revision> <city boundary GeoJSON>",
  );

const raw = await readFile(boundaryFile, "utf8");
const boundary = JSON.parse(raw) as FeatureCollection<Polygon | MultiPolygon>;
if (
  boundary.type !== "FeatureCollection" ||
  !boundary.features.length ||
  boundary.features.some(
    (feature) => !["Polygon", "MultiPolygon"].includes(feature.geometry?.type),
  )
)
  throw Error("Expected a city boundary FeatureCollection in EPSG:4326.");

const sql = postgres(url, { max: 1, connect_timeout: 5 });
try {
  await sql`SET search_path TO pg_catalog, extensions, public`;
  const [release] =
    await sql`SELECT manifest FROM ann_arbor.releases WHERE id = ${revision}`;
  if (release?.manifest.status !== "archive-inventory")
    throw Error("Use a staged archive inventory revision.");
  const counts: Record<string, { buffer: number; city: number }> = {};
  for (const [layer, buffer] of Object.entries<number>(
    release.manifest.counts,
  )) {
    const [result] = await sql`
      WITH boundary AS (
        SELECT ST_UnaryUnion(ST_Collect(ST_MakeValid(ST_GeomFromGeoJSON(feature->'geometry')))) AS geom
        FROM jsonb_array_elements(${raw}::text::jsonb->'features') AS feature
      )
      SELECT count(*)::int AS city FROM ann_arbor.${sql(layer)} f CROSS JOIN boundary b
      WHERE f.revision = ${revision} AND ST_Covers(b.geom, ST_PointOnSurface(f.geom))
    `;
    counts[layer] = { buffer, city: result.city };
  }
  console.log(
    JSON.stringify(
      {
        revision,
        boundary_sha256: createHash("sha256").update(raw).digest("hex"),
        counts,
      },
      null,
      2,
    ),
  );
} finally {
  await sql.end();
}
