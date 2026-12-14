import RBush from "rbush";
import type { Feature } from "geojson";
import { distance, sample, type Coord, type Journey } from "./routes";

export const direction = (a: Coord, b: Coord) =>
  ((Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) *
    180) /
    Math.PI +
    360) %
  360;
export const angleDelta = (from: number, to: number) =>
  ((to - from + 540) % 360) - 180;
const lerpPosition = (a: Coord, b: Coord, f: number): Coord => [
  a[0] + (b[0] - a[0]) * f,
  a[1] + (b[1] - a[1]) * f,
];

type Segment = {
  a: Coord;
  b: Coord;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  name: string;
  limit: number;
  oneway: number;
};
// Local fallback speeds use mph. Untagged OSM speed units default to km/h.
const defaults: Record<string, number> = {
  motorway: 65,
  trunk: 35,
  primary: 35,
  secondary: 35,
  tertiary: 35,
  residential: 25,
  living_street: 15,
  service: 15,
  track: 15,
};
function speedLimit(value: unknown, kind: string) {
  const match =
    typeof value === "string"
      ? /^(\d+(?:\.\d+)?)\s*(mph|km\/?h|kph)?$/i.exec(value.trim())
      : null;
  if (match && Number(match[1]) > 0)
    return Math.min(
      38,
      Number(match[1]) *
        (match[2]?.toLowerCase() === "mph" ? 0.44704 : 1 / 3.6),
    );
  return (defaults[kind] ?? 25) * 0.44704;
}
function coordsBBox(a: Coord, b: Coord) {
  return {
    minX: Math.min(a[0], b[0]),
    minY: Math.min(a[1], b[1]),
    maxX: Math.max(a[0], b[0]),
    maxY: Math.max(a[1], b[1]),
  };
}
function around(at: Coord, metres: number) {
  const y = metres / 111195,
    x = y / Math.cos((at[1] * Math.PI) / 180);
  return { minX: at[0] - x, minY: at[1] - y, maxX: at[0] + x, maxY: at[1] + y };
}

function projectPoint(at: Coord, a: Coord, b: Coord) {
  const scale = Math.cos((at[1] * Math.PI) / 180),
    dx = (b[0] - a[0]) * scale,
    dy = b[1] - a[1];
  const fraction = Math.max(
    0,
    Math.min(
      1,
      ((at[0] - a[0]) * scale * dx + (at[1] - a[1]) * dy) /
        (dx * dx + dy * dy || 1),
    ),
  );
  const point = lerpPosition(a, b, fraction);
  return { at: point, fraction, gap: distance(point, at) };
}

function roadSegments(features: Feature[]): Segment[] {
  return features.flatMap((feature) => {
    if (feature.geometry.type !== "LineString" || !feature.properties?.drive)
      return [];
    const p = feature.properties;
    let tags: Record<string, string> = {};
    try {
      tags = JSON.parse(p.tags);
    } catch {}
    const one = tags.oneway;
    const oneway =
      one === "-1"
        ? -1
        : one === "yes" ||
            one === "1" ||
            (!one && tags.junction === "roundabout") ||
            (!one && p.subclass === "motorway")
          ? 1
          : 0;
    const points = feature.geometry.coordinates as Coord[];
    const shared = {
      limit: speedLimit(tags.maxspeed, p.subclass),
      oneway,
      name: p.name || p.subclass.replaceAll("_", " "),
    };
    return points.slice(0, -1).flatMap((a, i) => {
      const b = points[i + 1];
      return distance(a, b) > 0.15
        ? [{ a, b, ...coordsBBox(a, b), ...shared }]
        : [];
    });
  });
}

export async function drivingFeatures(
  points: Coord[],
  signal?: AbortSignal,
  margin = 0.004,
): Promise<Feature[]> {
  if (!points.length) return [];
  const bounds = points.reduce<[number, number, number, number]>(
    (box, p) => [
      Math.min(box[0], p[0]),
      Math.min(box[1], p[1]),
      Math.max(box[2], p[0]),
      Math.max(box[3], p[1]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const request = new URLSearchParams({
    bbox: [
      Math.max(-83.96, bounds[0] - margin),
      Math.max(42.09, bounds[1] - margin),
      Math.min(-83.49, bounds[2] + margin),
      Math.min(42.46, bounds[3] + margin),
    ].join(","),
  });
  const response = await fetch("/api/map/city?" + request, { signal });
  if (!response.ok) throw Error("Mapped road attributes unavailable.");
  const data = await response.json();
  if (data.truncated) throw Error("Mapped road area is too large.");
  return data.features;
}

type Control = {
  at: number;
  kind: "stop" | "traffic_signals" | "crossing";
  id: string;
};
export type DriveProfile = {
  samples: { metres: number; seconds: number; speed: number }[];
  controls: Control[];
  seconds: number;
  metres: number;
};
export function buildDriveProfile(
  route: Journey,
  features: Feature[],
): DriveProfile {
  const metres = route.offsets.at(-1)!;
  const routeIndex = new RBush<{
    a: Coord;
    b: Coord;
    offset: number;
    length: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }>().load(
    route.points.slice(0, -1).map((a, i) => {
      const b = route.points[i + 1];
      return {
        a,
        b,
        ...coordsBBox(a, b),
        offset: route.offsets[i],
        length: route.offsets[i + 1] - route.offsets[i],
      };
    }),
  );
  const roadIndex = new RBush<Segment>().load(roadSegments(features));
  const controls: Control[] = [];
  for (const feature of features) {
    const p = feature.properties;
    if (
      feature.geometry.type !== "Point" ||
      p?.class !== "traffic" ||
      !["stop", "traffic_signals", "crossing"].includes(p.subclass)
    )
      continue;
    const point = feature.geometry.coordinates as Coord;
    if (p.subclass === "crossing") {
      try {
        if (JSON.parse(p.tags).crossing === "unmarked") continue;
      } catch {}
    }
    let best: { gap: number; at: number } | undefined;
    for (const s of routeIndex.search(around(point, 12))) {
      const hit = projectPoint(point, s.a, s.b);
      if (!best || hit.gap < best.gap)
        best = { gap: hit.gap, at: s.offset + s.length * hit.fraction };
    }
    if (
      best &&
      best.gap <= (p.subclass === "stop" ? 6 : 10) &&
      best.at > 12 &&
      best.at < metres - 8
    )
      controls.push({ at: best.at, kind: p.subclass, id: p.id });
  }
  const ordered = controls
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    .filter(
      (entry, i, all) =>
        !all
          .slice(Math.max(0, i - 6), i)
          .some(
            (other) => other.kind === entry.kind && entry.at - other.at < 14,
          ),
    );
  const stops = new Set([
    0,
    metres,
    ...ordered.filter((c) => c.kind !== "crossing").map((c) => c.at),
  ]);
  const breaks = new Set<number>([...stops, ...ordered.map((c) => c.at)]);
  for (let metre = 8; metre < metres; metre += 8) breaks.add(metre);
  const sorted = [...breaks].sort((a, b) => a - b);
  const nodes = sorted.flatMap((d, i) =>
    i > 0 && stops.has(d) && stops.has(sorted[i - 1])
      ? [(sorted[i - 1] + d) / 2, d]
      : [d],
  );
  const limits = nodes.map((d) => {
    const at = sample(route, d / metres),
      before = sample(route, Math.max(0, d - 10) / metres),
      after = sample(route, Math.min(metres, d + 10) / metres);
    let limit = Math.max(2, metres / route.seconds),
      closest = Infinity;
    for (const s of roadIndex.search(around(at.at, 12))) {
      const gap = projectPoint(at.at, s.a, s.b).gap;
      let difference = Math.abs(angleDelta(at.bearing, direction(s.a, s.b)));
      if (!s.oneway) difference = Math.min(difference, 180 - difference);
      else if (s.oneway < 0) difference = 180 - difference;
      if (gap < closest && gap < 12 && difference < 45) {
        closest = gap;
        limit = s.limit;
      }
    }
    const rotation = Math.abs(angleDelta(before.bearing, after.bearing));
    if (rotation > 15) limit = Math.min(limit, rotation > 55 ? 4.5 : 7.5);
    for (const control of ordered) {
      const gap = Math.abs(d - control.at);
      if (gap > 30) continue;
      limit = Math.min(
        limit,
        control.kind === "crossing"
          ? Math.max(4.5, gap * 0.5)
          : Math.max(0.6, Math.sqrt(4.4 * gap)),
      );
    }
    return stops.has(d) ? 0 : limit;
  });
  for (let i = 1; i < nodes.length; i++)
    limits[i] = Math.min(
      limits[i],
      Math.sqrt(limits[i - 1] ** 2 + 3.6 * (nodes[i] - nodes[i - 1])),
    );
  for (let i = nodes.length - 2; i >= 0; i--)
    limits[i] = Math.min(
      limits[i],
      Math.sqrt(limits[i + 1] ** 2 + 5 * (nodes[i + 1] - nodes[i])),
    );
  let seconds = 0;
  const samples = [{ metres: 0, seconds: 0, speed: 0 }];
  for (let i = 1; i < nodes.length; i++) {
    seconds += (2 * (nodes[i] - nodes[i - 1])) / (limits[i] + limits[i - 1]);
    samples.push({ metres: nodes[i], seconds, speed: limits[i] });
    if (ordered.some((c) => c.at === nodes[i] && c.kind !== "crossing")) {
      seconds += 2.5;
      samples.push({ metres: nodes[i], seconds, speed: 0 });
    }
  }
  return { samples, seconds, metres, controls: ordered };
}

export function profileDistance(profile: DriveProfile, seconds: number) {
  const items = profile.samples;
  let left = 0,
    right = items.length - 1;
  while (right - left > 1) {
    const mid = (left + right) >>> 1;
    if (items[mid].seconds <= seconds) left = mid;
    else right = mid;
  }
  const a = items[left],
    b = items[right];
  if (seconds >= profile.seconds)
    return { fraction: 1, holding: false, metresPerSecond: 0 };
  const duration = b.seconds - a.seconds;
  const elapsed = Math.max(0, Math.min(duration, seconds - a.seconds));
  const speed = a.speed + (b.speed - a.speed) * (elapsed / (duration || 1));
  const metres = a.metres + (a.speed + speed) * 0.5 * elapsed;
  return {
    fraction: Math.min(1, metres / profile.metres),
    holding: duration > 0 && a.metres === b.metres,
    metresPerSecond: speed,
  };
}
export function profileTime(profile: DriveProfile, progress: number) {
  const d = progress * profile.metres,
    items = profile.samples;
  let left = 0,
    right = items.length - 1;
  while (right - left > 1) {
    const mid = (left + right) >>> 1;
    if (items[mid].metres < d) left = mid;
    else right = mid;
  }
  const a = items[left],
    b = items[right];
  const partial = Math.max(0, Math.min(b.metres - a.metres, d - a.metres));
  if (!partial) return a.seconds;
  const acceleration = (b.speed - a.speed) / (b.seconds - a.seconds);
  const speed = Math.sqrt(
    Math.max(0, a.speed ** 2 + 2 * acceleration * partial),
  );
  return a.seconds + (2 * partial) / (a.speed + speed);
}
