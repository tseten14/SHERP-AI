import RBush from "rbush";
import type { Journey } from "@/components/navigation/routes";
import { frame, type Coord, type XY } from "./geo";
import type { Road } from "./geometry";

type Scene = { center: Coord; radius: number; roads: readonly Road[]; missing?: number };
type Segment = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  start: XY;
  dx: number;
  dz: number;
  length: number;
  reach: number;
  oneway: number;
};

const interiorMargin = 12;
const sampleSpacing = 4;
const maxUnmappedGap = 24;
const minimumAlignment = 0.7;
// Streamed worlds own immutable road arrays, so discarded worlds release the index.
const indexes = new WeakMap<readonly Road[], RBush<Segment> | null>();

function indexRoads(roads: readonly Road[]) {
  const saved = indexes.get(roads);
  if (saved !== undefined) return saved;
  const segments: Segment[] = [];
  for (const road of roads) {
    if (!road.drive || road.ambientClosed) continue;
    const reach = (road.width ?? 6) / 2 + 1.5;
    for (let i = 1; i < road.points.length; i++) {
      const start = road.points[i - 1];
      const [x, z] = road.points[i];
      const dx = x - start[0];
      const dz = z - start[1];
      const length = Math.hypot(dx, dz);
      if (length < 0.001) continue;
      segments.push({
        minX: Math.min(start[0], x) - reach,
        minY: Math.min(start[1], z) - reach,
        maxX: Math.max(start[0], x) + reach,
        maxY: Math.max(start[1], z) + reach,
        start,
        dx: dx / length,
        dz: dz / length,
        length,
        reach,
        oneway: road.oneway ?? 0,
      });
    }
  }
  const index = segments.length ? new RBush<Segment>().load(segments) : null;
  indexes.set(roads, index);
  return index;
}

function interiorSpan(a: XY, b: XY, size: number) {
  let enter = 0;
  let exit = 1;
  for (const axis of [0, 1] as const) {
    const delta = b[axis] - a[axis];
    if (!delta) {
      if (Math.abs(a[axis]) > size) return;
      continue;
    }
    const low = (-size - a[axis]) / delta;
    const high = (size - a[axis]) / delta;
    enter = Math.max(enter, Math.min(low, high));
    exit = Math.min(exit, Math.max(low, high));
  }
  if (enter < exit) return [enter, exit] as const;
}

function matchesRoad(
  index: RBush<Segment>,
  x: number,
  z: number,
  dx: number,
  dz: number,
) {
  for (const road of index.search({ minX: x, minY: z, maxX: x, maxY: z })) {
    const dot = dx * road.dx + dz * road.dz;
    const alignment = road.oneway ? dot * road.oneway : Math.abs(dot);
    if (alignment < minimumAlignment) continue;
    const px = x - road.start[0];
    const pz = z - road.start[1];
    const along = Math.max(
      0,
      Math.min(road.length, px * road.dx + pz * road.dz),
    );
    if (
      (px - along * road.dx) ** 2 + (pz - along * road.dz) ** 2 <=
      road.reach ** 2
    )
      return true;
  }
  return false;
}

/** Locate the first sustained unmapped stretch, measured on the authored route. */
export function unmappedRouteStart(
  route: Pick<Journey, "points" | "offsets">,
  scene: Scene,
): number | undefined {
  const size = scene.radius - interiorMargin;
  if (size <= 0 || route.points.length < 2 || scene.missing) return;
  const index = indexRoads(scene.roads);
  if (!index) return;
  const points = route.points.map(frame(scene.center).toLocal);
  let gapStart: number | undefined;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const span = interiorSpan(a, b, size);
    if (!span || span[0] > 0) gapStart = undefined;
    if (!span) continue;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.001) continue;
    const routeLength = route.offsets[i] - route.offsets[i - 1];
    const count = Math.ceil((length * (span[1] - span[0])) / sampleSpacing);
    const step = (span[1] - span[0]) / count;
    const sampleLength = routeLength * step;
    for (let j = 0; j < count; j++) {
      const position = span[0] + j * step;
      const t = position + step / 2;
      if (
        matchesRoad(
          index,
          a[0] + dx * t,
          a[1] + dz * t,
          dx / length,
          dz / length,
        )
      ) {
        gapStart = undefined;
        continue;
      }
      const at = route.offsets[i - 1] + routeLength * position;
      gapStart ??= at;
      if (at + sampleLength - gapStart > maxUnmappedGap) return gapStart;
    }
    if (span[1] < 1) gapStart = undefined;
  }
}
