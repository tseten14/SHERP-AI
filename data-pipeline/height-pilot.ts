import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import postgres from "postgres";
import { HeightSamples, readLas } from "./lidar-heights.ts";
import { pilotBounds, washtenawEpt } from "./usgs-ept.ts";

type Footprint = Polygon | MultiPolygon;
type Building = {
  id: string;
  source_id: string;
  subclass: string;
  name: string;
  height_m: number;
  base_m: number;
  height_basis: string;
  tags: Record<string, string>;
};
type Row = { id: string; geom: Footprint; properties: Building };
const lidarSource = "USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019";
const heightLabel = "Estimated from USGS lidar";
const method = "washtenaw-pilot-v4";
const matchBuffer = 0.003;

async function checksum(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function atomicJson(path: string, value: unknown) {
  await writeFile(path + ".part", JSON.stringify(value, null, 2) + "\n");
  await rename(path + ".part", path);
}

async function exists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function loadSamples(cache: string) {
  const manifest = JSON.parse(
    await readFile(join(cache, "nodes.json"), "utf8"),
  ) as {
    bounds: number[];
    inventory: { key: string; points: number }[];
  };
  if (JSON.stringify(manifest.bounds) !== JSON.stringify(pilotBounds))
    throw Error(
      "The lidar cache extent differs from the building pilot extent.",
    );
  const las = join(cache, "las");
  await mkdir(las, { recursive: true });
  // The EPT derivative uses metres. At the pilot's ground control point,
  // its ground returns agree with the USGS bare-earth DEM in metre units.
  const samples = new HeightSamples(pilotBounds, 1);
  const inputs = [];
  for (const node of manifest.inventory) {
    if (!/^\d+-\d+-\d+-\d+$/.test(node.key)) throw Error("Invalid EPT node.");
    const laz = join(cache, "ept-data", node.key + ".laz");
    const path = join(las, node.key + ".las");
    if (!(await exists(path))) {
      const temporary = path + ".temp.las";
      execFileSync("laspy", ["convert", laz, temporary], { stdio: "ignore" });
      await rename(temporary, path);
    }
    await readLas(path, (point, classification, first) =>
      samples.add(point, classification, first),
    );
    inputs.push({ ...node, sha256: await checksum(laz) });
  }
  return { samples, inputs };
}

async function loadBuildingFragments(
  sql: postgres.TransactionSql,
  path: string,
) {
  await sql`CREATE TEMP TABLE clipped_buildings (id text, feature text) ON COMMIT DROP`;
  const lines = createInterface({
    input: createReadStream(path),
    crlfDelay: Infinity,
  });
  let batch: { id: string; feature: string }[] = [];
  let count = 0;
  for await (const line of lines) {
    if (!line.trim()) continue;
    const feature = JSON.parse(line) as Feature<
      Footprint,
      Building & { source: string }
    >;
    if (
      feature.properties.source !== "osm" ||
      !feature.properties.id?.startsWith("osm/")
    )
      throw Error("Expected OSM building features.");
    batch.push({ id: feature.properties.id, feature: line });
    count++;
    if (batch.length < 500) continue;
    await sql`INSERT INTO clipped_buildings ${sql(batch, "id", "feature")}`;
    batch = [];
  }
  if (batch.length)
    await sql`INSERT INTO clipped_buildings ${sql(batch, "id", "feature")}`;
  if (!count) throw Error("The building extract is empty.");
  const [west, south, east, north] = pilotBounds;
  return sql<Row[]>`
    WITH fragments AS (
      SELECT id, feature::jsonb->'properties' AS props,
        ST_CollectionExtract(ST_MakeValid(ST_GeomFromGeoJSON(feature::jsonb->'geometry')), 3) AS geom
      FROM clipped_buildings
    ), merged AS (
      SELECT id, MIN(props::text)::jsonb AS properties,
        ST_Multi(ST_UnaryUnion(ST_Collect(geom ORDER BY ST_AsBinary(geom)))) AS geom
      FROM fragments GROUP BY id
    )
    SELECT id, ST_AsGeoJSON(geom, 9)::jsonb AS geom, properties
    FROM merged
    WHERE NOT ST_IsEmpty(geom)
      AND ST_Covers(ST_MakeEnvelope(${west}, ${south}, ${east}, ${north},4326), ST_PointOnSurface(geom))
      AND ST_IsValid(geom)
    ORDER BY id
  `;
}

export function chooseHeight(
  properties: Building,
  sample: ReturnType<HeightSamples["estimate"]>,
) {
  const explicit = properties.height_basis === "OSM height";
  const levels = properties.height_basis === "Estimated from OSM levels";
  const startYear = Number(properties.tags?.start_date?.match(/^\d{4}/)?.[0]);
  // An older survey can measure a demolished building or an unfinished site.
  const contradictsLevels =
    sample &&
    levels &&
    (sample.height_m < properties.height_m * 0.6 ||
      sample.height_m > properties.height_m * 1.6);
  if (
    !sample ||
    explicit ||
    sample.height_m <= properties.base_m ||
    startYear >= 2016 ||
    contradictsLevels
  )
    return { properties, confidence: explicit ? 0.8 : 0.35 };
  return {
    properties: {
      ...properties,
      height_m: sample.height_m,
      height_basis: heightLabel,
    },
    confidence: 0.65,
  };
}

export async function stagePilot(
  url: string,
  archive: string,
  cache: string,
  out: string,
) {
  await mkdir(out, { recursive: true });
  const archiveHash = await checksum(archive);
  const extracted = join(out, archiveHash.slice(0, 16) + "-buildings.geojsonl");
  if (!(await exists(extracted))) {
    const [west, south, east, north] = pilotBounds;
    const temporary = extracted + ".part";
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
        "-t_srs",
        "EPSG:4326",
        "-spat_srs",
        "EPSG:4326",
        "-spat",
        String(west - matchBuffer),
        String(south - matchBuffer),
        String(east + matchBuffer),
        String(north + matchBuffer),
        "-where",
        "class = 'buildings' AND source = 'osm'",
        "-nlt",
        "PROMOTE_TO_MULTI",
        "-lco",
        "COORDINATE_PRECISION=9",
      ],
      { stdio: "inherit" },
    );
    await rename(temporary, extracted);
  }
  const { samples, inputs } = await loadSamples(cache);
  const revision = createHash("sha256")
    .update(
      JSON.stringify({ method, bounds: pilotBounds, archiveHash, inputs }),
    )
    .digest("hex")
    .slice(0, 24);
  const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    await sql.unsafe(
      await readFile(new URL("catalog.sql", import.meta.url), "utf8"),
    );
    const manifest = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${revision},0))`;
      const [prior] = await tx<
        { manifest: Record<string, unknown> }[]
      >`SELECT manifest FROM ann_arbor.releases WHERE id = ${revision}`;
      if (prior) return prior.manifest;
      const buildings = await loadBuildingFragments(tx, extracted);
      if (!buildings.length)
        throw Error("No buildings intersect the pilot bounds.");
      const before: Record<string, number> = {};
      const after: Record<string, number> = {};
      const tileCounts = { buildings: 0, building_parts: 0 };
      let exact5Before = 0;
      let exact5After = 0;
      let supportedByLidar = 0;
      const examples = [];
      const assignment = new Map<string, unknown[]>();
      for (const row of buildings) {
        const previous = row.properties;
        const basis = previous.height_basis ?? "Style fallback";
        before[basis] = (before[basis] ?? 0) + 1;
        if (previous.height_m === 5) exact5Before++;
        const part = previous.subclass === "building_part";
        const sample = part ? undefined : samples.estimate(row.geom);
        if (sample) supportedByLidar++;
        const { properties, confidence } = chooseHeight(previous, sample);
        const selected = properties.height_basis ?? "Style fallback";
        after[selected] = (after[selected] ?? 0) + 1;
        if (properties.height_m === 5) exact5After++;
        const layer = part ? "building_parts" : "buildings";
        tileCounts[layer]++;
        const rows = assignment.get(layer) ?? [];
        rows.push({
          id: row.id,
          source_id: properties.source_id,
          confidence,
          geom: row.geom,
          properties,
          provenance: {
            geometry: {
              source: "osm",
              source_id: properties.source_id,
              base_archive_sha256: archiveHash,
              method: "union of zoom-16 tile fragments",
            },
            height:
              selected === heightLabel
                ? {
                    source: "usgs_3dep",
                    source_id: lidarSource,
                    license: "US public domain",
                    year: 2016,
                    method,
                    ...sample,
                  }
                : { source: "osm", source_id: properties.source_id, basis },
          },
        });
        assignment.set(layer, rows);
        if (sample && previous.name)
          examples.push({
            id: row.id,
            name: previous.name,
            before: previous.height_m,
            after: properties.height_m,
            lidar: sample.height_m,
            basis: selected,
          });
      }
      const manifest = {
        revision,
        status: "height-pilot",
        bounds: pilotBounds,
        building_scope: "building representative point inside pilot rectangle",
        archive_sha256: archiveHash,
        method,
        sources: [
          {
            source: "osm",
            attribution: "© OpenStreetMap contributors",
            license: "ODbL-1.0",
            url: "https://www.openstreetmap.org/copyright",
          },
          {
            source: "usgs_3dep",
            attribution: "USGS 3DEP / NRCS 2016 Washtenaw lidar",
            license: "US public domain",
            url: washtenawEpt + "/ept.json",
            vertical_datum: "NAVD88 (Geoid12b), EPT elevation in metres",
          },
        ],
        lidar_nodes: inputs,
        lidar_points_by_class: samples.counts,
        lidar_supported: supportedByLidar,
        before,
        after,
        exact_5_m: { before: exact5Before, after: exact5After },
        counts: tileCounts,
        named_examples: examples.slice(0, 25),
      };
      await tx`INSERT INTO ann_arbor.releases (id, manifest) VALUES (${revision}, ${JSON.stringify(manifest)}::text::jsonb)`;
      for (const [layer, rows] of assignment) {
        for (let start = 0; start < rows.length; start += 300) {
          await tx`
            INSERT INTO ann_arbor.${tx(layer)}
              (revision,id,source,source_id,license,confidence,fetched_at,geom,properties,provenance)
            SELECT ${revision}, id, 'osm', source_id, 'ODbL-1.0', confidence, now(),
              ST_SetSRID(ST_GeomFromGeoJSON(geom),4326), properties, provenance
            FROM jsonb_to_recordset(${JSON.stringify(rows.slice(start, start + 300))}::text::jsonb)
              AS v(id text, source_id text, confidence real, geom jsonb, properties jsonb, provenance jsonb)
          `;
        }
      }
      return manifest;
    });
    await atomicJson(join(out, "height-pilot-manifest.json"), manifest);
    return manifest;
  } finally {
    await sql.end();
  }
}

if (import.meta.main) {
  const [, , archive, cache, out] = process.argv;
  const url = process.env.MAP_PIPELINE_DATABASE_URL;
  if (!archive || !cache || !out || !url)
    throw Error(
      "Usage: MAP_PIPELINE_DATABASE_URL=… node data-pipeline/height-pilot.ts <expanded archive> <lidar cache> <output directory>",
    );
  const manifest = await stagePilot(url, archive, cache, out);
  console.log(
    JSON.stringify(
      {
        revision: manifest.revision,
        counts: manifest.counts,
        before: manifest.before,
        after: manifest.after,
      },
      null,
      2,
    ),
  );
}
