import RBush from "rbush";
import type { Road } from "./geometry";
import type { XY } from "./geo";

type Segment = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  a: XY;
  dx: number;
  dz: number;
  span: number;
  half: number;
  from: number;
  to: number;
  elevationA?: number;
  elevationB?: number;
  surveyed: boolean;
  bridge: boolean;
  material: string;
  speedLimit?: number;
};
export const offRoad = {
  surface: "Terrain",
  grip: 0.6,
  height: 0,
  speedLimit: undefined as number | undefined,
};
const grip = (surface: string) =>
  /ice/.test(surface)
    ? 0.2
    : /sand|mud|grass/.test(surface)
      ? 0.46
      : /unpaved|gravel|compacted|dirt|earth|ground|cobble/.test(surface)
        ? 0.67
        : 0.9;
const fraction = (n: number) => Math.max(0, Math.min(1, n));
type RoadProfile = Road & { deckProfile?: readonly number[] };
/** Geometry provides signed offsets in terrain metres; a bridge tag alone supplies no heights. */
export function roadOffset(road: RoadProfile, i: number) {
  const v = road.deckProfile?.[i];
  return Number.isFinite(v) ? v! : (road.deck ?? 0);
}
type DirectedDeck = {
  deck: number;
  deckEnd?: number;
  surfaceA?: number;
  surfaceB?: number;
  a?: XY;
  dx?: number;
  dz?: number;
  length?: number;
};
export function edgeDeck(
  e: DirectedDeck,
  x: number,
  z: number,
  ground?: (x: number, z: number) => number,
) {
  if (
    (e.deckEnd === undefined && e.surfaceA === undefined) ||
    !e.a ||
    !e.length
  )
    return e.deck;
  const t = fraction(
    ((x - e.a[0]) * (e.dx ?? 0) + (z - e.a[1]) * (e.dz ?? 0)) / e.length,
  );
  if (ground && e.surfaceA !== undefined && e.surfaceB !== undefined)
    return Math.max(
      0,
      e.surfaceA + (e.surfaceB - e.surfaceA) * t - ground(x, z),
    );
  return e.deck + ((e.deckEnd ?? e.deck) - e.deck) * t;
}
function projected(s: Segment, x: number, z: number) {
  const along = (x - s.a[0]) * s.dx + (z - s.a[1]) * s.dz;
  const t = fraction(along / s.span);
  return {
    pastEnd: Math.max(0, -along, along - s.span),
    height:
      s.elevationA === undefined
        ? undefined
        : s.elevationA + ((s.elevationB ?? s.elevationA) - s.elevationA) * t,
    distance: Math.hypot(
      x - s.a[0] - t * s.span * s.dx,
      z - s.a[1] - t * s.span * s.dz,
    ),
    offset: s.from + (s.to - s.from) * t,
  };
}
export class DrivingSurface {
  readonly hasDecks: boolean;
  private readonly tree = new RBush<Segment>();
  private readonly elevated = new RBush<Segment>();
  constructor(roads: RoadProfile[], ground?: (x: number, z: number) => number) {
    const segments: Segment[] = [];
    for (const road of roads) {
      if (!road.drive) continue;
      const half = (road.width ?? 5) / 2;
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1],
          b = road.points[i],
          span = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (span < 0.001) continue;
        const from = roadOffset(road, i - 1),
          to = roadOffset(road, i);
        segments.push({
          a,
          span,
          dx: (b[0] - a[0]) / span,
          dz: (b[1] - a[1]) / span,
          half,
          from,
          to,
          elevationA:
            road.deckProfile && ground ? ground(...a) + from : undefined,
          elevationB:
            road.deckProfile && ground ? ground(...b) + to : undefined,
          surveyed: !!road.deckProfile,
          bridge: !!road.bridge,
          material: road.surface ?? "",
          speedLimit: road.speedLimit,
          minX: Math.min(a[0], b[0]) - half,
          maxX: Math.max(a[0], b[0]) + half,
          minY: Math.min(a[1], b[1]) - half,
          maxY: Math.max(a[1], b[1]) + half,
        });
      }
    }
    this.tree.load(segments);
    const decks = segments.filter((s) => s.from !== 0 || s.to !== 0);
    this.hasDecks = !!decks.length;
    this.elevated.load(decks);
  }
  sample(
    x: number,
    z: number,
    terrain: number,
    reference?: number,
    yaw?: number,
  ) {
    let best: Segment | undefined,
      score = Infinity,
      offset = 0,
      supported = terrain;
    for (const s of this.tree.search({ minX: x, maxX: x, minY: z, maxY: z })) {
      const hit = projected(s, x, z);
      if (
        hit.distance > s.half ||
        (s.surveyed && hit.pastEnd > 0.06 + hit.distance * 0.1)
      )
        continue;
      const h = hit.height ?? terrain + hit.offset;
      const clearance = reference === undefined ? 0 : Math.abs(h - reference);
      if (hit.offset !== 0 && clearance > 1.65) continue;
      const alignment =
        yaw === undefined
          ? 1
          : Math.abs(s.dx * Math.sin(yaw) - s.dz * Math.cos(yaw));
      if (yaw !== undefined && alignment < 0.53) continue;
      const cost =
        clearance +
        hit.distance * (reference === undefined ? 0.22 : 0.04) +
        (1 - alignment) * 7;
      if (cost < score) {
        best = s;
        score = cost;
        offset = hit.offset;
        supported = h;
      }
    }
    if (!best) return { ...offRoad, height: terrain };
    const surface = best.material.replaceAll("_", " ") || "Mapped roadway";
    return {
      surface: best.surveyed
        ? surface + " · surveyed deck"
        : best.bridge && !offset
          ? "Bridge · terrain elevation"
          : surface,
      grip: grip(best.material),
      height: supported,
      speedLimit: best.speedLimit,
    };
  }
  /** Only the measured running surface is known; represent it as a two-sided contact sheet. */
  intersectsDeck(
    x: number,
    z: number,
    terrain: number,
    bottom: number,
    top: number,
    radius: number,
  ) {
    if (!this.hasDecks) return false;
    for (const s of this.elevated.search({
      minX: x - radius,
      maxX: x + radius,
      minY: z - radius,
      maxY: z + radius,
    })) {
      const hit = projected(s, x, z),
        height = hit.height ?? terrain + hit.offset;
      if (
        hit.pastEnd <= radius + 0.06 + hit.distance * 0.1 &&
        hit.offset > 0.15 &&
        hit.distance <= s.half + radius &&
        bottom < height &&
        top > height
      )
        return true;
    }
    return false;
  }
}

// World windows are immutable. Share their road index between physics, route and traffic renderers.
const cache = new WeakMap<Road[], DrivingSurface>();
export function drivingSurfaces(
  roads: Road[],
  ground: (x: number, z: number) => number,
) {
  let index = cache.get(roads);
  if (!index) {
    index = new DrivingSurface(roads, ground);
    cache.set(roads, index);
  }
  return index;
}
