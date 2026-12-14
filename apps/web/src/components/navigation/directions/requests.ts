import type { Coord, Journey, Place, Turn } from "../routes";

export type DirectionMode = "car" | "truck" | "walk" | "cycle";

// The routing API uses costing names in the query and Valhalla's travel
// modes and types in the individual maneuvers.
const profiles = {
  car: { costing: "auto", travel: "drive", types: ["car"] },
  truck: { costing: "auto", travel: "drive", types: ["truck"] },
  walk: { costing: "pedestrian", travel: "pedestrian", types: ["foot"] },
  cycle: {
    costing: "bicycle",
    travel: "bicycle",
    types: ["hybrid", "road", "cross", "mountain"],
  },
};

function coordinate(point: unknown): point is Coord {
  return (
    Array.isArray(point) &&
    point.length === 2 &&
    point.every(Number.isFinite) &&
    Math.abs(point[0]) <= 180 &&
    Math.abs(point[1]) <= 90
  );
}

function usable(value: unknown, mode: DirectionMode): value is Journey {
  if (!value || typeof value !== "object") return false;
  const { points, offsets, km, seconds, turns } = value as Journey;
  if (
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    !Number.isFinite(km) ||
    km < 0 ||
    !Array.isArray(points) ||
    points.length < 2 ||
    !points.every(coordinate) ||
    !Array.isArray(offsets) ||
    offsets.length !== points.length ||
    offsets[0] !== 0 ||
    !(offsets.at(-1)! > 0) ||
    !offsets.every(
      (d, i) => Number.isFinite(d) && (!i || d >= offsets[i - 1]),
    ) ||
    !Array.isArray(turns) ||
    !turns.length
  )
    return false;

  const profile = profiles[mode];
  return turns.every(
    (turn: Turn & { travel_mode?: string }, i) =>
      Number.isInteger(turn?.begin_shape_index) &&
      turn.begin_shape_index >= (i ? turns[i - 1].begin_shape_index : 0) &&
      turn.begin_shape_index < points.length &&
      typeof turn.instruction === "string" &&
      Number.isFinite(turn.time) &&
      turn.time >= 0 &&
      (turn.street_names === undefined ||
        (Array.isArray(turn.street_names) &&
          turn.street_names.every((name) => typeof name === "string"))) &&
      (turn.travel_mode === undefined || turn.travel_mode === profile.travel) &&
      (turn.travel_type === undefined ||
        profile.types.includes(turn.travel_type)),
  );
}

export async function fetchDirections(
  from: Place,
  to: Place,
  mode: DirectionMode,
  signal: AbortSignal,
): Promise<Journey[]> {
  signal.throwIfAborted();
  if (!coordinate(from.at) || !coordinate(to.at))
    throw Error("Choose two valid locations.");
  if (from.at[0] === to.at[0] && from.at[1] === to.at[1])
    throw Error("Choose a different destination.");
  const params = new URLSearchParams({
    from: from.at.join(","),
    to: to.at.join(","),
    mode: profiles[mode].costing,
  });
  const vehicle = mode === "car" || mode === "truck" ? mode : undefined;
  if (vehicle) params.set("vehicle", vehicle);

  const timeout = AbortSignal.timeout(16_000);
  let response: Response;
  let data: { routes?: unknown[]; vehicle?: unknown; error?: unknown } | null;
  try {
    response = await fetch("/api/map/route?" + params, {
      signal: AbortSignal.any([signal, timeout]),
      cache: "no-store",
    });
    data = await response.json();
  } catch {
    signal.throwIfAborted();
    throw Error(
      timeout.aborted
        ? "Directions timed out. Try again."
        : "Directions are unavailable. Check your connection and try again.",
    );
  }
  signal.throwIfAborted();
  if (!response.ok)
    throw Error(
      typeof data?.error === "string"
        ? data.error
        : "Directions are unavailable.",
    );
  if (data?.vehicle !== undefined && data.vehicle !== vehicle)
    throw Error("The returned route uses a different travel mode.");

  // An alternate can be faster than the provider's preferred route.
  const routes: Journey[] = Array.isArray(data?.routes)
    ? data.routes.filter((route) => usable(route, mode))
    : [];
  if (!routes.length)
    throw Error("No route found for this travel mode. Try a nearby location.");
  routes.sort((a, b) => a.seconds - b.seconds || a.km - b.km);
  const seen = new Set<string>();
  return routes.filter(({ points }) => {
    const key = JSON.stringify(points);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function routeName({ turns, offsets }: Journey): string {
  // Count repeated maneuvers on the same street together, then list the
  // longest streets in the order the traveler reaches them.
  const streets = new Map<string, number>();
  turns.forEach((turn, i) => {
    const name = turn.street_names?.find((s) => s.trim())?.trim();
    if (!name) return;
    const end = turns[i + 1]?.begin_shape_index ?? offsets.length - 1;
    const length = offsets[end] - offsets[turn.begin_shape_index];
    if (length > 0) streets.set(name, (streets.get(name) ?? 0) + length);
  });
  const longest = [...streets].sort((a, b) => b[1] - a[1]).slice(0, 2);
  if (!longest.length) return "";
  const names = [...streets.keys()].filter((name) =>
    longest.some(([street]) => street === name),
  );
  return "Via " + names.join(" & ");
}

export function durationText(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return minutes + " min";
  const hours = Math.floor(minutes / 60) + " h";
  return minutes % 60
    ? hours + " " + String(minutes % 60).padStart(2, "0")
    : hours;
}

export function distanceText(route: Journey): string {
  const metres = route.km * 1000 || route.offsets.at(-1)!;
  const miles = metres / 1609.344;
  return miles < 0.1
    ? Math.round(metres / 0.3048) + " ft"
    : miles.toFixed(1) + " mi";
}
