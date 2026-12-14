export type Coord = [number, number];
export type Place = { name: string; at: Coord };
export const places: Place[] = [
  { name: "University of Michigan Diag", at: [-83.73825, 42.27695] },
  { name: "Michigan Stadium", at: [-83.7492, 42.2657] },
  { name: "North Campus", at: [-83.7164, 42.2917] },
  { name: "Michigan Union", at: [-83.74079, 42.27506] },
  { name: "Downtown Ann Arbor", at: [-83.7483, 42.2802] },
  { name: "Nichols Arboretum", at: [-83.7277, 42.2812] },
];
export type Turn = {
  begin_shape_index: number;
  instruction: string;
  street_names?: string[];
  bearing_after?: number;
  travel_type?: string;
  time: number;
};
export type Journey = {
  stopFractions?: number[];
  deliveries?: Place[];
  points: Coord[];
  offsets: number[];
  turns: Turn[];
  seconds: number;
  km: number;
};
// Valhalla sends latitude first in millionths of a degree. MapLibre expects longitude first.
export function decode(shape: string) {
  if (typeof shape !== "string" || shape.length > 2_000_000)
    throw Error("Invalid route geometry");
  const points: Coord[] = [];
  let i = 0,
    lat = 0,
    lon = 0;
  function number() {
    let value = 0,
      shift = 0,
      byte;
    do {
      byte = shape.charCodeAt(i++) - 63;
      if (!Number.isFinite(byte) || byte < 0 || byte > 63 || shift > 30)
        throw Error("Invalid route geometry");
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  }
  while (i < shape.length) {
    lat += number();
    lon += number();
    if (Math.abs(lat) > 90e6 || Math.abs(lon) > 180e6)
      throw Error("Route coordinates exceed WGS 84 bounds");
    points.push([lon / 1e6, lat / 1e6]);
  }
  return points;
}
const rad = Math.PI / 180;
export function distance(a: Coord, b: Coord) {
  const h =
    Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) *
      Math.cos(b[1] * rad) *
      Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
// Offsets are cumulative metres along the shape. The provider summary stays in kilometres.
export function indexRoute(leg: {
  shape: string;
  maneuvers: Turn[];
  summary: { time: number; length: number };
}): Journey {
  const points = decode(leg.shape),
    offsets = [0];
  for (let i = 1; i < points.length; i++)
    offsets.push(offsets[i - 1] + distance(points[i - 1], points[i]));
  if (
    !offsets.at(-1) ||
    !Number.isFinite(leg.summary?.time) ||
    leg.summary.time <= 0 ||
    !Number.isFinite(leg.summary.length) ||
    leg.summary.length < 0
  )
    throw Error("Invalid route summary");
  if (
    !Array.isArray(leg.maneuvers) ||
    !leg.maneuvers.length ||
    leg.maneuvers.some(
      (turn, i, turns) =>
        !Number.isInteger(turn?.begin_shape_index) ||
        turn.begin_shape_index < 0 ||
        turn.begin_shape_index >= points.length ||
        (i > 0 && turn.begin_shape_index < turns[i - 1].begin_shape_index) ||
        typeof turn.instruction !== "string" ||
        (turn.street_names !== undefined &&
          (!Array.isArray(turn.street_names) ||
            turn.street_names.some((name) => typeof name !== "string"))) ||
        !Number.isFinite(turn.time) ||
        turn.time < 0,
    )
  )
    throw Error("Invalid route maneuvers");
  return {
    points,
    offsets,
    turns: leg.maneuvers,
    seconds: leg.summary.time,
    km: leg.summary.length,
  };
}
function position(r: Journey, d: number): Coord {
  let lo = 0,
    hi = r.points.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (r.offsets[mid] <= d) lo = mid;
    else hi = mid;
  }
  const a = r.points[lo],
    b = r.points[hi],
    f = (d - r.offsets[lo]) / (r.offsets[hi] - r.offsets[lo] || 1);
  const at: Coord = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  return at;
}
export function sample(r: Journey, progress: number) {
  const total = r.offsets.at(-1)!,
    d = Math.max(0, Math.min(1, progress)) * total;
  const at = position(r, d);
  // A short chord straddles the vertex so heading changes through a turn while position stays on the road.
  const a = position(r, Math.max(0, d - 3)),
    b = position(r, Math.min(total, d + 3));
  const dl = (b[0] - a[0]) * rad;
  const bearing =
    Math.atan2(
      Math.sin(dl) * Math.cos(b[1] * rad),
      Math.cos(a[1] * rad) * Math.sin(b[1] * rad) -
        Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos(dl),
    ) / rad;
  let left = 0,
    right = r.turns.length;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if (r.offsets[r.turns[mid].begin_shape_index] <= d) left = mid + 1;
    else right = mid;
  }
  const next = left === r.turns.length ? -1 : left;
  return { at, bearing, d, next };
}
