import type { NextRequest } from "next/server";
import { admitApiRequest } from "@/lib/accounts.mjs";
import { GATE_COOKIE, parseGateSession } from "@/lib/site-gate.mjs";
import { sameMapOrigin } from "@/lib/map/origin";
import { database } from "@/lib/map/city-store";
import { groups } from "@/components/navigation/city-objects";
import { readBoundedBody, requestMediaType } from "@/lib/request-body";

type Event = {
  id: string;
  classification: (typeof groups)[number];
  time: number;
  distance: number;
  side: "left" | "ahead" | "right";
};

export async function POST(request: NextRequest) {
  if (!database || process.env.MAP_RECORD_RUNS !== "1")
    return new Response(null, { status: 204 });
  if (!sameMapOrigin(request)) return new Response(null, { status: 403 });
  if (requestMediaType(request) !== "application/json")
    return new Response(null, { status: 415 });
  try {
    const session = await parseGateSession(
      request.cookies.get(GATE_COOKIE)?.value,
    );
    if (!session) return new Response(null, { status: 401 });
    if (!(await admitApiRequest("drive-runs", session.username)))
      return new Response(null, {
        status: 429,
        headers: { "Cache-Control": "private, no-store", "Retry-After": "60" },
      });
    const body = await readBoundedBody(request, 650_000);
    if (!body) return new Response(null, { status: 413 });
    const run = JSON.parse(new TextDecoder().decode(body));
    const bounded = (value: unknown, max: number) =>
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= max;
    if (
      !run ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(run.id) ||
      !bounded(run.distance, 150000) ||
      !bounded(run.seconds, 21600) ||
      !Number.isInteger(run.stops) ||
      !bounded(run.stops, 3000) ||
      !Array.isArray(run.events) ||
      run.events.length > 5000 ||
      !run.events.every(
        (e: Event) =>
          e &&
          typeof e.id === "string" &&
          e.id.length <= 180 &&
          groups.includes(e.classification) &&
          bounded(e.time, run.seconds) &&
          bounded(e.distance, 60.1) &&
          ["left", "ahead", "right"].includes(e.side),
      )
    )
      return new Response(null, { status: 400 });
    await database.begin(async (sql) => {
      const inserted =
        await sql`INSERT INTO drive_runs (id,distance_m,elapsed_s,stops)
        VALUES (${run.id},${run.distance},${run.seconds},${run.stops}) ON CONFLICT DO NOTHING RETURNING id`;
      if (inserted.length && run.events.length) {
        const rows = run.events.map((e: Event, i: number) => ({
          run_id: run.id,
          ordinal: i,
          t: e.time,
          object_id: e.id,
          class: e.classification,
          distance: e.distance,
          side: e.side,
        }));
        await sql`INSERT INTO drive_detections ${sql(rows)}`;
      }
    });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 400 });
  }
}
