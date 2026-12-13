import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { readCityArchive } from "@/lib/map/city-store";
import { coverage, type Street } from "@/features/realworld/offline-network";
import restrictions from "@/features/realworld/turn-rules.json";
import { detailFile } from "@/features/realworld/detail-scene";
import { tagsOf, type WorldFeature } from "@/features/realworld/geo";
import { depotRailServiceWay } from "@/features/realworld/street-inventory";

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
  const turnWays = new Set(Object.keys(restrictions.ways));
  for (const rules of Object.values(restrictions.ways))
    for (const rule of rules) turnWays.add(String(rule[2]));
  for (const row of db
    .prepare("SELECT feature FROM objects WHERE drive=1 ORDER BY id")
    .iterate()) {
    const f = JSON.parse(String(row.feature)) as WorldFeature;
    const tags = tagsOf(f);
    if (
      f.geometry.type !== "LineString" ||
      f.properties.id === depotRailServiceWay ||
      /^(no|private|customers|delivery|agricultural|forestry)$/.test(
        tags.motorcar || tags.motor_vehicle || tags.vehicle || tags.access,
      )
    )
      continue;
    const one = tags.oneway ?? (tags.junction === "roundabout" ? "yes" : "no");
    const street: Street = [
      f.properties.name ?? "",
      one === "-1" ? -1 : /^(yes|true|1)$/.test(one) ? 1 : 0,
      f.geometry.coordinates as Street[2],
    ];
    if (f.properties.id && turnWays.has(f.properties.id))
      street.push(f.properties.id);
    streets.push(street);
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

async function detailDownload(head: boolean) {
  const path = join(process.cwd(), "map-data", detailFile);
  const file = await stat(path).catch(() => undefined);
  if (!file?.isFile() || !file.size) return new Response(null, { status: 404 });
  return new Response(
    head ? null : (Readable.toWeb(createReadStream(path)) as ReadableStream),
    {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Length": String(file.size),
        "Content-Disposition": 'attachment; filename="' + detailFile + '"',
        "Cache-Control": "private, no-store",
      },
    },
  );
}

function local(url: URL) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export async function HEAD(request: Request) {
  const url = new URL(request.url);
  return local(url) && url.searchParams.has("detail")
    ? detailDownload(true)
    : new Response(null, { status: 404 });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!local(url)) return new Response(null, { status: 404 });
  if (url.searchParams.has("detail")) return detailDownload(false);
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
