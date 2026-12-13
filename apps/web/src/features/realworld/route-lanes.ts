import { distance, type Journey } from "@/components/navigation/routes";
import RBush from "rbush";
import { downtownLaneOffset, downtownLanes } from "./downtown-lanes";
import { clamp, frame, type Coord, type XY } from "./geo";
import { closest } from "./physics";
import type { TrafficLayout } from "./traffic-network";

type Edge = Pick<
  TrafficLayout["edges"][number],
  "a" | "b" | "dx" | "dz" | "offset" | "drive" | "turns" | "lane"
>;
type Entry = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  edge: Edge;
};

const sampleSpacing = (route: Journey) => Math.max(8, (route.km * 1000) / 12000);

type LaneMatch = Pick<Edge, "offset" | "turns" | "lane">;

/**
 * A journey may start outside the loaded window. Match each sample against
 * its first available road, always starting from the unshifted provider path.
 * Keep only lane metadata so retired windows and their graphs can be freed.
 */
export function streamedLanes(route: Journey) {
  const matches = new Map<number, LaneMatch>();
  const spacing = sampleSpacing(route);
  const total = route.offsets.reduce((count, offset, i) =>
    i ? count + Math.max(1, Math.ceil((offset - route.offsets[i - 1]) / spacing)) : count, 0);
  let current = route;
  return (center: Coord, edges: readonly Edge[]) => {
    if (matches.size === total) return current;
    const path = routeLanes(route, center, edges, matches);
    if (path !== route) current = path;
    else if (current === route) current = downtownLanes(route);
    return current;
  };
}

/** Place playback in the same directed lanes used by ambient vehicles. */
export function routeLanes(
  route: Journey,
  center: Coord,
  edges: readonly Edge[],
  matches?: Map<number, LaneMatch>,
) {
  const project = frame(center);
  const index = new RBush<Entry>();
  index.load(
    edges
      .filter((edge) => edge.drive)
      .map((edge) => ({
        minX: Math.min(edge.a[0], edge.b[0]),
        maxX: Math.max(edge.a[0], edge.b[0]),
        minY: Math.min(edge.a[1], edge.b[1]),
        maxY: Math.max(edge.a[1], edge.b[1]),
        edge,
      })),
  );

  const mapped = route.points.map(project.toLocal);
  const points: XY[] = [mapped[0]];
  const source = [0];
  const spacing = sampleSpacing(route);
  for (let i = 1; i < mapped.length; i++) {
    const [x, z] = mapped[i - 1];
    const [u, v] = mapped[i];
    // A change of tangent plane must not renumber samples at a spacing boundary.
    const length = matches
      ? route.offsets[i] - route.offsets[i - 1]
      : Math.hypot(u - x, v - z);
    const parts = Math.max(1, Math.ceil(length / spacing));
    for (let step = 1; step <= parts; step++) {
      const t = step / parts;
      points.push([x + (u - x) * t, z + (v - z) * t]);
    }
    source.push(points.length - 1);
  }

  const added = new Map<Edge, LaneMatch>();
  const segments = points.slice(1).map(([x, z], i) => {
    const [u, v] = points[i];
    const length = Math.hypot(x - u, z - v) || 1;
    const dx = (x - u) / length,
      dz = (z - v) / length;
    const known = matches?.get(i);
    if (known) return { dx, dz, offset: known.offset, edge: known };
    const midpoint: XY = [(x + u) / 2, (z + v) / 2];
    const [mx, mz] = midpoint;
    let best: Edge | undefined,
      score = 3.5;
    for (const { edge } of index.search({
      minX: mx - 3.5,
      maxX: mx + 3.5,
      minY: mz - 3.5,
      maxY: mz + 3.5,
    })) {
      const alignment = dx * edge.dx + dz * edge.dz;
      if (alignment < 0.82) continue;
      const [a, b] = closest(midpoint, edge.a, edge.b);
      const error = Math.hypot(mx - a, mz - b) + (1 - alignment) * 2;
      if (error >= score) continue;
      best = edge;
      score = error;
    }
    if (best && matches) {
      const lane = added.get(best) ?? {
        offset: best.offset,
        turns: best.turns,
        lane: best.lane,
      };
      added.set(best, lane);
      matches.set(i, lane);
      return { dx, dz, offset: lane.offset, edge: lane };
    }
    return { dx, dz, offset: best?.offset ?? 0, edge: best };
  });
  if (matches && !added.size) return route;
  if (!segments.some(({ edge }) => edge)) return route;

  // A partially loaded scene still covers only part of a route. Use the
  // known downtown corridor until the mapped directed lanes extend that far.
  segments.forEach((segment, i) => {
    if (segment.edge) return;
    segment.offset =
      downtownLaneOffset(
        project.toGeo(...points[i]),
        project.toGeo(...points[i + 1]),
      ) ?? 0;
  });

  // A mapped turn-only lane can override the normal preference for the rightmost lane.
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    const next = segments[i + 1];
    const { edge } = segment;
    if (!edge?.turns || !edge.lane || next.edge === edge) continue;
    const turn = Math.atan2(
      segment.dx * next.dz - segment.dz * next.dx,
      segment.dx * next.dx + segment.dz * next.dz,
    );
    const movement =
      Math.abs(turn) < 0.48 ? "through" : turn > 0 ? "right" : "left";
    const lanes = edge.turns.split("|").reverse();
    if (lanes.length !== edge.lane.count) continue;
    const lane = lanes.findIndex((tags) =>
      tags
        .split(";")
        .some(
          (tag) =>
            tag === movement ||
            tag === "slight_" + movement ||
            tag === "none" ||
            !tag,
        ),
    );
    if (lane < 1) continue;
    for (let j = i; j >= 0 && segments[j].edge === edge; j--)
      segments[j].offset = edge.offset - lane * edge.lane.width;
  }

  const shifted = points.map(([x, z], i): XY => {
    const before = segments[Math.max(0, i - 1)];
    const after = segments[Math.min(i, segments.length - 1)];
    const dot = before.dx * after.dx + before.dz * after.dz;
    const scale = 1 / Math.max(1, 1 + dot);
    return [
      x - (before.dz * before.offset + after.dz * after.offset) * scale,
      z + (before.dx * before.offset + after.dx * after.offset) * scale,
    ];
  });
  const track: Coord[] = [];
  const indices: number[] = [];
  shifted.forEach(([x, z], i) => {
    indices.push(track.length);
    const before = segments[i - 1],
      after = segments[i];
    if (
      !before?.edge ||
      !after?.edge ||
      before.dx * after.dx + before.dz * after.dz >= 0.65
    ) {
      track.push(project.toGeo(x, z));
      return;
    }
    const [u, v] = shifted[i - 1],
      [a, b] = shifted[i + 1];
    const incoming = Math.hypot(x - u, z - v),
      outgoing = Math.hypot(a - x, b - z);
    const reach = Math.min(5, incoming * 0.4, outgoing * 0.4);
    if (reach < 0.75) {
      track.push(project.toGeo(x, z));
      return;
    }
    indices[i] += 2;
    for (let step = 0; step <= 4; step++) {
      const t = step / 4,
        r = 1 - t;
      track.push(
        project.toGeo(
          x +
            reach *
              ((r * r * (u - x)) / incoming + (t * t * (a - x)) / outgoing),
          z +
            reach *
              ((r * r * (v - z)) / incoming + (t * t * (b - z)) / outgoing),
        ),
      );
    }
  });
  const offsets = [0];
  for (let i = 1; i < track.length; i++) {
    const span = distance(track[i - 1], track[i]);
    if (span < 0.01) return route;
    offsets.push(offsets[i - 1] + span);
  }
  if (matches) {
    // Keep the provider distance at each original vertex. Discovering a
    // bend many blocks ahead must not move the car or reset the clock.
    for (let i = source.length - 1; i > 0; i--) {
      const a = indices[source[i - 1]], b = indices[source[i]];
      const scale = (route.offsets[i] - route.offsets[i - 1]) / (offsets[b] - offsets[a]);
      for (let j = a + 1; j < b; j++)
        offsets[j] = route.offsets[i - 1] + (offsets[j] - offsets[a]) * scale;
      offsets[b] = route.offsets[i];
    }
  }
  const length = offsets.at(-1)!;
  const turns = route.turns.map((turn) => ({
    ...turn,
    begin_shape_index: indices[source[turn.begin_shape_index]],
  }));
  const stopFractions = route.stopFractions?.map((fraction) => {
    const d = fraction * route.offsets.at(-1)!;
    const i = route.offsets.findIndex((offset) => offset >= d);
    if (i <= 0) return i === 0 ? 0 : 1;
    const t = clamp(
      (d - route.offsets[i - 1]) / (route.offsets[i] - route.offsets[i - 1]),
      0,
      1,
    );
    const a = offsets[indices[source[i - 1]]],
      b = offsets[indices[source[i]]];
    return (a + (b - a) * t) / length;
  });
  return {
    ...route,
    points: track,
    offsets,
    turns,
    stopFractions,
    km: length / 1000,
  };
}
