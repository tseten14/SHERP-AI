import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";

const layers = [
  "buildings",
  "building_parts",
  "roads",
  "lanes",
  "sidewalks",
  "crossings",
  "signals",
  "signs",
  "street_lights",
  "poles",
  "hydrants",
  "trees",
  "poi_shops",
  "transit_stops",
  "parks",
  "water",
  "parking",
  "barriers",
  "terrain_meta",
  "sam3_footprints",
] as const;
type Layer = (typeof layers)[number];
type Properties = {
  id: string;
  source: string;
  source_id: string;
  class: string;
  subclass: string;
  drive?: boolean;
  tags?: Record<string, string>;
};
const extent = [-83.835, 42.205, -83.645, 42.345] as const;
const method = "osm-archive-v1";

export function inventoryLayer(p: Properties): Layer | undefined {
  const { subclass: kind } = p;
  if (p.class === "buildings")
    return kind === "building_part" ? "building_parts" : "buildings";
  if (p.drive) return "roads";
  if (p.class === "ground") {
    if (kind === "sidewalk") return "sidewalks";
    if (kind === "crossing") return "crossings";
    if (["park", "garden", "nature_reserve"].includes(kind)) return "parks";
    if (kind === "water") return "water";
  }
  if (p.class === "traffic") {
    if (kind === "crossing") return "crossings";
    if (kind === "traffic_signals") return "signals";
    if (["stop", "give_way", "traffic_sign"].includes(kind)) return "signs";
  }
  if (p.class === "furniture") {
    if (kind === "street_lamp") return "street_lights";
    if (kind === "fire_hydrant") return "hydrants";
  }
  if (p.class === "greenery" && ["tree", "tree_row"].includes(kind))
    return "trees";
  if (
    p.class === "utilities" &&
    ["pole", "utility_pole", "power_pole", "telegraph_pole"].includes(kind)
  )
    return "poles";
  if (p.class === "places") return "poi_shops";
  if (p.class === "transit") {
    if (
      [
        "bus_station",
        "bus_stop",
        "stop_position",
        "platform",
        "station",
      ].includes(kind)
    )
      return "transit_stops";
    if (kind === "parking") return "parking";
  }
  if (p.class === "waterways") return "water";
  if (p.class === "barriers") return "barriers";
}

async function readArchive(archive: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  const db = new DatabaseSync(archive, { readOnly: true });
  try {
    const { manifest } =
      db.prepare("SELECT manifest FROM city_metadata").get() ?? {};
    const metadata = JSON.parse(String(manifest)) as {
      osm_timestamp?: string;
      built_on?: string;
    };
    if (!metadata.built_on || !/^\d{4}-\d{2}-\d{2}$/.test(metadata.built_on))
      throw Error("The city archive needs a dated source manifest.");
    return { hash: hash.digest("hex"), metadata };
  } finally {
    db.close();
  }
}

async function extract(archive: string, path: string) {
  if (
    await stat(path).then(
      (file) => file.size > 0,
      () => false,
    )
  )
    return;
  const temporary = path + "." + process.pid + ".part";
  const [west, south, east, north] = extent;
  execFileSync(
    "ogr2ogr",
    [
      "-overwrite",
      "-f",
      "GeoJSONSeq",
      temporary,
      archive,
      "-oo",
      "ZOOM_LEVEL=16",
      "-spat_srs",
      "EPSG:4326",
      "-spat",
      String(west),
      String(south),
      String(east),
      String(north),
      "-t_srs",
      "EPSG:4326",
      "-where",
      "source = 'osm'",
      "-lco",
      "COORDINATE_PRECISION=9",
    ],
    { stdio: "inherit" },
  );
  await rename(temporary, path);
}

async function stageArchive(
  url: string,
  archive: string,
  output: string,
  heightRevision?: string,
) {
  await mkdir(output, { recursive: true });
  const { hash, metadata } = await readArchive(archive);
  const path = join(output, hash.slice(0, 16) + "-osm.geojsonl");
  const revision = createHash("sha256")
    .update(JSON.stringify({ method, hash, heightRevision }))
    .digest("hex")
    .slice(0, 24);
  const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    await sql`SET search_path TO pg_catalog, extensions, public`;
    const manifest = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${revision},0))`;
      const [loaded] =
        await tx`SELECT manifest FROM ann_arbor.releases WHERE id=${revision}`;
      if (loaded) return loaded.manifest;
      if (heightRevision) {
        const [pilot] =
          await tx`SELECT manifest FROM ann_arbor.releases WHERE id=${heightRevision}`;
        if (
          pilot?.manifest.status !== "height-pilot" ||
          pilot?.manifest.archive_sha256 !== hash
        )
          throw Error(
            "Height revision must be a pilot derived from the same archive.",
          );
      }
      // Existing releases and invalid height revisions need no new extraction.
      await extract(archive, path);
      await tx`CREATE TEMP TABLE archive_fragments (layer text NOT NULL, id text NOT NULL, feature text NOT NULL) ON COMMIT DROP`;
      const reader = createInterface({
        input: createReadStream(path),
        crlfDelay: Infinity,
      });
      let batch: { layer: Layer; id: string; feature: string }[] = [];
      let omittedFragments = 0;
      for await (const line of reader) {
        if (!line.trim()) continue;
        const f = JSON.parse(line);
        const p = f.properties as Properties;
        if (p.source !== "osm" || !p.id?.startsWith("osm/") || !p.source_id)
          throw Error("The archive contains unrecognized provenance.");
        const layer = inventoryLayer(p);
        if (!f.geometry || !layer) {
          omittedFragments++;
          continue;
        }
        batch.push({ layer, id: p.id, feature: line });
        if (batch.length < 750) continue;
        await tx`INSERT INTO archive_fragments ${tx(batch, "layer", "id", "feature")}`;
        batch = [];
      }
      if (batch.length)
        await tx`INSERT INTO archive_fragments ${tx(batch, "layer", "id", "feature")}`;
      await tx`CREATE INDEX ON archive_fragments (layer,id)`;
      await tx`INSERT INTO ann_arbor.releases (id,manifest) VALUES (${revision},'{}')`;
      const counts: Record<string, number> = {};
      const [west, south, east, north] = extent;
      // Reassemble tile fragments by feature ID before applying the release boundary.
      for (const layer of layers) {
        const result = await tx`
          WITH shapes AS (
            SELECT id, feature::jsonb->'properties' AS properties,
              ST_MakeValid(ST_GeomFromGeoJSON(feature::jsonb->'geometry')) AS geom
            FROM archive_fragments WHERE layer=${layer}
          ), merged AS (
            SELECT id, min(properties::text)::jsonb AS properties,
              ST_UnaryUnion(ST_Collect(geom ORDER BY ST_AsBinary(geom))) AS geom
            FROM shapes GROUP BY id
          ), scoped AS (
            SELECT * FROM merged WHERE NOT ST_IsEmpty(geom) AND ST_IsValid(geom)
              AND ST_Covers(ST_MakeEnvelope(${west},${south},${east},${north},4326),ST_PointOnSurface(geom))
          )
          INSERT INTO ann_arbor.${tx(layer)}
            (revision,id,source,source_id,license,confidence,fetched_at,geom,properties,provenance)
          SELECT ${revision},id,'osm',properties->>'source_id','ODbL-1.0',0.5,
            ${metadata.built_on!}::date::timestamptz, geom, properties,
            jsonb_build_object('geometry',jsonb_build_object('archive_sha256',${hash}::text,'zoom',16,
              'method','union of tile fragments'))
          FROM scoped
        `;
        counts[layer] = result.count;
      }
      let enriched = 0;
      if (heightRevision) {
        const result = await tx`
          UPDATE ann_arbor.buildings b SET
            properties = b.properties || jsonb_build_object('height_m', p.properties->'height_m','height_basis',p.properties->'height_basis'),
            confidence = p.confidence,
            provenance = b.provenance || jsonb_build_object('height', p.provenance->'height')
          FROM ann_arbor.buildings p
          WHERE b.revision=${revision} AND p.revision=${heightRevision} AND b.id=p.id
            AND p.properties->>'height_basis'='Estimated from USGS lidar'
        `;
        enriched = result.count;
      }
      const manifest = {
        revision,
        status: "archive-inventory",
        bounds: extent,
        method,
        archive_sha256: hash,
        osm_timestamp: metadata.osm_timestamp,
        archive_date: metadata.built_on,
        height_revision: heightRevision ?? null,
        lidar_enriched: enriched,
        counts,
        omitted_fragments: omittedFragments,
        sources: [
          {
            source: "osm",
            license: "ODbL-1.0",
            url: "https://www.openstreetmap.org/copyright",
          },
          ...(enriched
            ? [
                {
                  source: "usgs_3dep",
                  license: "US public domain",
                  url: "https://www.usgs.gov/3d-elevation-program",
                },
              ]
            : []),
        ],
      };
      await tx`UPDATE ann_arbor.releases SET manifest=${JSON.stringify(manifest)}::text::jsonb WHERE id=${revision}`;
      return manifest;
    });
    const file = join(output, "archive-inventory-manifest.json");
    const temporary = file + "." + process.pid + ".part";
    await writeFile(temporary, JSON.stringify(manifest, null, 2) + "\n");
    await rename(temporary, file);
    return manifest;
  } finally {
    await sql.end();
  }
}

if (import.meta.main) {
  const [, , archive, output, heightRevision] = process.argv;
  const url = process.env.MAP_PIPELINE_DATABASE_URL;
  if (
    !archive ||
    !output ||
    !url ||
    (heightRevision && !/^[a-f0-9]{24}$/.test(heightRevision))
  )
    throw Error(
      "Usage: node --env-file=<env file> data-pipeline/archive-inventory.ts <archive> <output> [height revision]",
    );
  const manifest = await stageArchive(url, archive, output, heightRevision);
  console.log(JSON.stringify(manifest, null, 2));
}
