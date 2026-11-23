import {
  decode,
  distance,
  indexRoute,
  type Coord,
  type Journey,
} from "@/components/navigation/routes";
import { solve, type Delivery } from "@/components/navigation/solver";

function local(p: unknown): p is Coord {
  return (
    Array.isArray(p) &&
    p.length === 2 &&
    p.every(Number.isFinite) &&
    p[0] >= -83.95 &&
    p[0] <= -83.5 &&
    p[1] >= 42.1 &&
    p[1] <= 42.45
  );
}
async function upstream(action: string, params: object, signal: AbortSignal) {
  const base = (
    process.env.VALHALLA_URL ?? "https://valhalla1.openstreetmap.de"
  ).replace(/\/?$/, "/");
  const res = await fetch(new URL(action, base), {
    method: "POST",
    body: JSON.stringify(params),
    headers: { "Content-Type": "application/json" },
    signal,
    ...(action === "sources_to_targets"
      ? { next: { revalidate: 300 } }
      : { cache: "no-store" as const }),
  });
  if (!res.ok) throw Error("Road service could not process these locations.");
  return res.json();
}
const bad = (error: string, status = 400) =>
  Response.json({ error }, { status });
type MatchPoint = {
  lon?: number;
  lat?: number;
  type: string;
  begin_route_discontinuity?: boolean;
  end_route_discontinuity?: boolean;
  edge_index?: number;
};
export async function POST(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return bad("Missing input.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 32000) {
      await reader.cancel();
      return bad("Input exceeds 32 KB.", 413);
    }
    chunks.push(part.value);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    return bad("Invalid JSON.");
  }
  const coords = body?.points;
  if (!Array.isArray(coords) || coords.length < 2 || !coords.every(local))
    return bad("Choose at least two Ann Arbor locations.");
  const locations = coords.map(([lon, lat]: Coord) => ({ lon, lat }));
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(25000)]);
  try {
    if (body.task === "match") {
      if (coords.length > 250) return bad("Maximum 250 GPS observations.");
      const data = await upstream(
        "trace_attributes",
        {
          shape: locations,
          costing: "auto",
          shape_match: "map_snap",
          best_paths: 2,
          trace_options: { search_radius: 80 },
          filters: {
            action: "include",
            attributes: [
              "shape",
              "matched.point",
              "matched.type",
              "matched.edge_index",
              "matched.begin_route_discontinuity",
              "matched.end_route_discontinuity",
              "edge.begin_shape_index",
              "edge.end_shape_index",
            ],
          },
        },
        signal,
      );
      const geometry = decode(data.shape);
      const observations = (data.matched_points as MatchPoint[]).map((p) =>
        p.type !== "unmatched" && local([p.lon, p.lat])
          ? ([p.lon!, p.lat!] as Coord)
          : null,
      );
      if (observations.length !== coords.length || !geometry.length)
        throw Error();
      // Split the geometry at graph discontinuities to avoid drawing a road across the gap.
      const breaks = new Set<number>();
      for (const p of data.matched_points as MatchPoint[]) {
        const edge = data.edges?.[p.edge_index ?? -1];
        if (edge && p.begin_route_discontinuity)
          breaks.add(edge.end_shape_index + 1);
        if (edge && p.end_route_discontinuity)
          breaks.add(edge.begin_shape_index);
      }
      const cuts = [
        0,
        ...Array.from(breaks)
          .filter((i) => i > 0 && i < geometry.length)
          .sort((a, b) => a - b),
        geometry.length,
      ];
      const segments = cuts
        .slice(1)
        .map((end, i) => geometry.slice(cuts[i], end))
        .filter((s) => s.length > 1);
      const alt = data.alternate_paths?.[0];
      const ambiguous = observations.map((p, i) => {
        const other = alt?.matched_points?.[i];
        return (
          !!p &&
          local([other?.lon, other?.lat]) &&
          distance(p, [other.lon, other.lat]) > 8
        );
      });
      return Response.json({
        segments,
        observations,
        ambiguous,
        alternative: alt?.shape ? decode(alt.shape) : [],
        gaps: breaks.size,
      });
    }
    if (
      body.task !== "optimize" ||
      coords.length < 3 ||
      coords.length > 7 ||
      ![1, 2].includes(body.fleet) ||
      !Number.isInteger(body.capacity) ||
      body.capacity < 1 ||
      body.capacity > 999 ||
      !Array.isArray(body.jobs) ||
      body.jobs.length !== coords.length ||
      !body.jobs.every(
        (j: Delivery) =>
          j &&
          [j.demand, j.earliest, j.latest].every(Number.isInteger) &&
          j.demand >= 0 &&
          j.demand <= 999 &&
          j.earliest >= 0 &&
          j.latest >= j.earliest &&
          j.latest <= 1440,
      )
    )
      return bad("Check stops, capacity and delivery windows.");
    if (new Set(coords.map((p: Coord) => p.join(","))).size !== coords.length)
      return bad("Choose distinct stops.");
    const matrix = await upstream(
      "sources_to_targets",
      {
        sources: locations,
        targets: locations,
        costing: "auto",
        units: "kilometers",
      },
      signal,
    );
    const times = matrix.sources_to_targets.map((row: { time: number }[]) =>
      row.map((c) => c.time),
    );
    if (
      times.length !== coords.length ||
      !times.every(
        (r: number[]) =>
          r.length === coords.length &&
          r.every((t) => Number.isFinite(t) && t >= 0),
      )
    )
      return bad("Some stops are unreachable.", 422);
    const { best, baseline, baselineSeconds } = solve(
      times,
      body.jobs,
      body.fleet,
      body.capacity,
    );
    if (!best)
      return bad("No feasible tour meets these windows and capacities.", 422);
    const cache = new Map<string, Promise<Journey>>();
    function tour(order: number[]) {
      const key = order.join(",");
      if (!cache.has(key))
        cache.set(
          key,
          upstream(
            "route",
            {
              locations: [0, ...order, 0].map((i) => locations[i]),
              costing: "auto",
              units: "kilometers",
            },
            signal,
          ).then((data) => {
            const legs: Journey[] = data.trip.legs.map(indexRoute);
            const combined: Journey = {
              points: [],
              offsets: [],
              turns: [],
              seconds: 0,
              km: 0,
            };
            const arrivals: number[] = [];
            for (const leg of legs) {
              const skip = combined.points.length ? 1 : 0;
              const shift = combined.points.length - skip;
              const offset = combined.offsets.at(-1) ?? 0;
              combined.points.push(...leg.points.slice(skip));
              combined.offsets.push(
                ...leg.offsets.slice(skip).map((d) => d + offset),
              );
              combined.turns.push(
                ...leg.turns.map((t) => ({
                  ...t,
                  begin_shape_index: t.begin_shape_index + shift,
                })),
              );
              arrivals.push(combined.offsets.at(-1)!);
              combined.seconds += leg.seconds;
              combined.km += leg.km;
            }
            combined.stopFractions = arrivals.slice(0, -1).map(
              (d) => d / combined.offsets.at(-1)!,
            );
            return combined;
          }),
        );
      return cache.get(key)!;
    }
    const [original, optimized] = await Promise.all([
      Promise.all(baseline.map(tour)),
      Promise.all(best.tours.map(tour)),
    ]);
    return Response.json({
      original,
      optimized,
      baseline,
      orders: best.tours,
      baselineSeconds: baselineSeconds ?? null,
      seconds: best.seconds,
    });
  } catch {
    return bad(
      "Valhalla could not complete this request. Check road coverage or retry.",
      503,
    );
  }
}
