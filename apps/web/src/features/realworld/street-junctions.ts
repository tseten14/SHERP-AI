import type { Road } from "./geometry";
import type { XY } from "./geo";

type Approach = { ux: number; uz: number; half: number; length: number };
type Junction = {
  at: XY;
  approaches: Approach[];
  roads: { road: Road; point: number }[];
};
const cross = (a: XY, b: XY, c: XY) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function convexHull(points: XY[]): XY[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function half(sequence: XY[]) {
    const out: XY[] = [];
    for (const p of sequence) {
      while (
        out.length >= 2 &&
        cross(out[out.length - 2], out[out.length - 1], p) <= 0
      )
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  }
  return [...half(points), ...half(points.reverse())];
}

/** Fill corner gaps only where paved approaches share a mapped node and vertical layer. */
export function pavedJunctions(
  roads: Road[],
  openings?: Map<Road, Map<number, number>>,
  taperWidths = false,
  returns?: XY[][],
) {
  const nodes = new Map<string, Junction>();
  for (const road of roads) {
    if (
      !road.drive ||
      road.bridge ||
      road.layer ||
      /unpaved|dirt|earth|sand|gravel|grass/.test(road.surface ?? "")
    )
      continue;
    for (let i = 0; i < road.points.length; i++) {
      const at = road.points[i];
      const key = [
        Math.round(at[0] * 100),
        Math.round(at[1] * 100),
        road.layer ?? 0,
      ].join("/");
      const node = nodes.get(key) ?? { at, approaches: [], roads: [] };
      node.roads.push({ road, point: i });
      for (const other of [road.points[i - 1], road.points[i + 1]]) {
        if (!other) continue;
        const dx = other[0] - at[0],
          dz = other[1] - at[1],
          len = Math.hypot(dx, dz);
        if (len < 0.12) continue;
        const ux = dx / len,
          uz = dz / len;
        if (node.approaches.some((a) => a.ux * ux + a.uz * uz > 0.998))
          continue;
        node.approaches.push({
          ux,
          uz,
          length: len,
          half: (road.width ?? 5) / 2,
        });
      }
      nodes.set(key, node);
    }
  }
  const polygons: XY[][] = [];
  for (const { at, approaches, roads } of nodes.values()) {
    // Two distinct ways ending at a bend have square end caps. Close the
    // outer wedge, but keep the curb continuous through ordinary way splits.
    const bend = approaches.length === 2 && roads.length > 1;
    if (!bend && approaches.length < 3) continue;
    // At a ramp fork the through lanes can change width at the same node
    // as the slip lane. Follow only the straightest continuation.
    let taper: Approach | undefined;
    let span = 0;
    let alignment = -0.96;
    if (
      bend ||
      (approaches.length === 3 &&
        roads.some(({ road }) => road.kind?.endsWith("_link")))
    ) {
      for (let i = 0; i < approaches.length; i++)
        for (let j = i + 1; j < approaches.length; j++) {
          const a = approaches[i],
            b = approaches[j];
          const dot = a.ux * b.ux + a.uz * b.uz;
          if (dot >= alignment) continue;
          alignment = dot;
          const change = Math.abs(a.half - b.half);
          taper =
            taperWidths && change > 0.1 ? (a.half < b.half ? a : b) : undefined;
          span = Math.min(24, change * 8);
        }
      if (bend && !taper && alignment < -0.999999) continue;
    }
    if (openings && !bend) {
      const radius = Math.max(...approaches.map(({ half }) => half)) + 0.45;
      for (const { road, point } of roads) {
        const cut = openings.get(road) ?? new Map<number, number>();
        cut.set(point, radius);
        openings.set(road, cut);
      }
    }
    if (
      returns &&
      !bend &&
      approaches.every((a) => a.half <= 10) &&
      roads.every(
        ({ road }) =>
          !/^(motorway|trunk|track|service)/.test(road.kind ?? "") &&
          !road.roundabout,
      )
    ) {
      // Intersect the inward-facing offset rays in angular order. Only
      // adjacent arms can share a curb. Skip acute forks and short stubs.
      approaches.sort(
        (a, b) => Math.atan2(a.uz, a.ux) - Math.atan2(b.uz, b.ux),
      );
      for (const [i, a] of approaches.entries()) {
        const b = approaches[(i + 1) % approaches.length];
        const sin = a.ux * b.uz - a.uz * b.ux,
          cos = a.ux * b.ux + a.uz * b.uz;
        if (sin < 0.76) continue;
        const ta = (b.half + cos * a.half) / sin;
        const tb = (a.half + cos * b.half) / sin;
        if (Math.min(ta, tb) < 0) continue;
        const reach = Math.min(
          3.4,
          0.78 * Math.min(a.half, b.half),
          a.length - ta,
          b.length - tb,
        );
        if (reach < 0.65) continue;
        const x = at[0] + ta * a.ux - a.half * a.uz,
          z = at[1] + ta * a.uz + a.half * a.ux;
        const arc: XY[] = [];
        for (let k = 0; k <= 5; k++) {
          const u = reach * (1 - k / 5) ** 2,
            v = reach * (k / 5) ** 2;
          arc.push([x + a.ux * u + b.ux * v, z + a.uz * u + b.uz * v]);
        }
        returns.push(arc);
        // A single convex hull would cut across the curve. The fan also
        // masks the straight gutters up to the tangent points.
        for (let j = 1; j < arc.length; j++)
          polygons.push([at, arc[j - 1], arc[j]]);
      }
    }
    const corners: XY[] = [];
    for (const { ux, uz, half } of approaches)
      for (const side of [-1, 1])
        corners.push([at[0] - side * uz * half, at[1] + side * ux * half]);
    if (taper) {
      const { ux, uz, length, half } = taper;
      const d = Math.min(length, span);
      for (const side of [-1, 1])
        corners.push([
          at[0] + d * ux - side * uz * half,
          at[1] + d * uz + side * ux * half,
        ]);
    }
    const hull = convexHull(corners);
    if (hull.length >= 3) polygons.push(hull);
  }
  return polygons;
}

/** Leave space for crossing traffic on the approaches to a mapped junction. */
export function curbSections(
  points: XY[],
  openings?: ReadonlyMap<number, number>,
) {
  if (!openings?.size) return [points];
  const distances = [0];
  for (let i = 1; i < points.length; i++)
    distances.push(
      distances[i - 1] +
        Math.hypot(
          points[i][0] - points[i - 1][0],
          points[i][1] - points[i - 1][1],
        ),
    );
  const cuts = [...openings]
    .map(([index, radius]) => [
      distances[index] - radius,
      distances[index] + radius,
    ])
    .sort((a, b) => a[0] - b[0]);
  cuts.push([distances.at(-1)!, Infinity]);
  const chunks: XY[][] = [];
  let from = 0;
  let segment = 1;
  for (const [start, end] of cuts) {
    const chunk: XY[] = [];
    const to = Math.min(start, distances.at(-1)!);
    for (; from < to && segment < points.length; segment++) {
      const a = distances[segment - 1],
        b = distances[segment];
      if (b <= from || a >= to || b <= a) {
        if (a >= to) break;
        continue;
      }
      const point = (distance: number): XY => {
        const t = (distance - a) / (b - a);
        const p = points[segment - 1],
          q = points[segment];
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      };
      if (!chunk.length) chunk.push(point(Math.max(a, from)));
      chunk.push(point(Math.min(b, to)));
      if (b >= to) break;
    }
    if (chunk.length > 1) chunks.push(chunk);
    from = Math.max(from, end);
  }
  return chunks;
}
