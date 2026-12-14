import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import type { Sql } from "postgres";

export async function seedMapArchive(
  sql: Sql,
  archive: string,
  directory: string,
) {
  // The existing catalog is the publication marker, including when the user
  // explicitly imported a different inventory. Preserve its observations.
  if ((await sql`SELECT 1 FROM public.map_catalog WHERE id = 1`).length) return;

  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  const digest = hash.digest("hex");
  const extracted = join(directory, `archive-${digest.slice(0, 16)}.geojsonl`);
  if (
    !(await stat(extracted).then(
      (file) => file.size > 0,
      () => false,
    ))
  ) {
    const part = extracted + "." + process.pid + ".part";
    execFileSync(
      "ogr2ogr",
      [
        "-f",
        "GeoJSONSeq",
        part,
        archive,
        "-oo",
        "ZOOM_LEVEL=16",
        "-t_srs",
        "EPSG:4326",
        "-lco",
        "COORDINATE_PRECISION=9",
      ],
      { stdio: "inherit" },
    );
    await rename(part, extracted);
  }

  const snapshot = new DatabaseSync(archive, { readOnly: true });
  try {
    const manifest = JSON.parse(
      String(
        snapshot.prepare("SELECT manifest FROM city_metadata").get()?.manifest,
      ),
    );
    await sql.begin(async (tx) => {
      // Concurrent first launches must agree on a single seed before inspecting the catalog.
      await tx`SELECT pg_advisory_xact_lock(hashtext('sherp-map-archive-seed'))`;
      if ((await tx`SELECT 1 FROM public.map_catalog WHERE id = 1`).length)
        return;

      await tx`CREATE TEMP TABLE archive_features (kind int, feature text) ON COMMIT DROP`;
      const input = createInterface({
        input: createReadStream(extracted),
        crlfDelay: Infinity,
      });
      const lines = async function* () {
        const csv = (kind: number, json: string) =>
          kind + ',"' + json.replaceAll('"', '""') + '"\n';
        for await (const line of input) {
          if (line.trim()) yield csv(1, line);
        }
        for (const row of snapshot
          .prepare("SELECT feature FROM objects")
          .iterate()) {
          yield csv(0, String(row.feature));
        }
      };
      await pipeline(
        lines(),
        await tx`COPY archive_features FROM STDIN WITH (FORMAT CSV)`.writable(),
      );
      const merge = await readFile(
        new URL("./seed-map-archive.sql", import.meta.url),
        "utf8",
      );
      await tx.unsafe(merge);
      const counts = await tx<{ class: string; count: number }[]>`
        SELECT class, count(*)::int AS count FROM public.map_objects GROUP BY class
      `;
      const loaded = Object.fromEntries(
        counts.map(({ class: name, count }) => [name, count]),
      );
      if (!loaded.buildings || !loaded.traffic || !loaded.greenery)
        throw Error("The archive seed is incomplete.");
      const data = {
        ...manifest,
        counts: loaded,
        archive_sha256: digest,
        storage: "local-postgis",
      };
      await tx`INSERT INTO public.map_catalog (id, manifest) VALUES (1, ${JSON.stringify(data)}::text::jsonb)`;
    });
    await sql`ANALYZE public.map_objects`;
  } finally {
    snapshot.close();
  }
}
