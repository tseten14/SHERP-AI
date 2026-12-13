import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { readCityArchive } from "@/lib/map/city-store";
import { coverage, type Street } from "@/features/realworld/offline-network";
import { tagsOf, type WorldFeature } from "@/features/realworld/geo";

export const runtime = "nodejs";
const revision =
  "47367b58ca079b91297e2db258665e85b125cea396f90f8da69bcc9d2ccd380d";

async function prepare() {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(
    join(process.cwd(), "map-data", "ann-arbor.mbtiles"),
  ))
    hash.update(chunk);
  if (hash.digest("hex") !== revision) throw Error("Archive revision mismatch");
  const db = readCityArchive();
  const streets: Street[] = [];
  for (const row of db
    .prepare("SELECT feature FROM objects WHERE drive=1 ORDER BY id")
    .iterate()) {
    const f = JSON.parse(String(row.feature)) as WorldFeature;
    const tags = tagsOf(f);
    if (
      f.geometry.type !== "LineString" ||
      /^(no|private|customers|delivery|agricultural|forestry)$/.test(
        tags.motorcar || tags.motor_vehicle || tags.vehicle || tags.access,
      )
    )
      continue;
    const one = tags.oneway ?? (tags.junction === "roundabout" ? "yes" : "no");
    streets.push([
      f.properties.name ?? "",
      one === "-1" ? -1 : /^(yes|true|1)$/.test(one) ? 1 : 0,
      f.geometry.coordinates as Street[2],
    ]);
  }
  const payload = JSON.stringify(streets);
  const counts = Object.fromEntries(
    db
      .prepare("SELECT class,count(*) AS n FROM objects GROUP BY class")
      .all()
      .map((row) => [row.class, row.n]),
  );
  const manifest = {
    coverage,
    counts,
    streets: streets.length,
    bytes: Buffer.byteLength(payload),
    sha256: createHash("sha256").update(payload).digest("hex"),
    archiveSha256: revision,
    archiveBytes: 93925376,
    source:
      "2026-11-23 · © OpenStreetMap contributors (ODbL), City of Ann Arbor",
    memoryEstimateBytes: Buffer.byteLength(payload) * 24,
  };
  return { manifest, payload };
}
let building: ReturnType<typeof prepare> | undefined;

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    return new Response(null, { status: 404 });
  try {
    const pack = await (building ??= prepare());
    const headers = { "Cache-Control": "private, no-store" };
    return url.searchParams.has("streets")
      ? new Response(pack.payload, {
          headers: { ...headers, "Content-Type": "application/json" },
        })
      : Response.json(pack.manifest, { headers });
  } catch {
    building = undefined;
    return Response.json(
      {
        error:
          "City archive unavailable or damaged. Restore the bundled archive and restart the local app.",
      },
      { status: 503 },
    );
  }
}
