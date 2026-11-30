import type { Road } from "./geometry";
import type { XY } from "./geo";

type Approach = { ux: number; uz: number; half: number };
type Junction = { at: XY; approaches: Approach[] };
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
export function pavedJunctions(roads: Road[]) {
  const nodes = new Map<string, Junction>();
  for (const road of roads) {
    if (
      !road.drive ||
      road.bridge ||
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
      const node = nodes.get(key) ?? { at, approaches: [] };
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
        node.approaches.push({ ux, uz, half: (road.width ?? 5) / 2 });
      }
      nodes.set(key, node);
    }
  }
  const polygons: XY[][] = [];
  for (const { at, approaches } of nodes.values()) {
    if (approaches.length < 3) continue;
    const corners: XY[] = [];
    for (const { ux, uz, half } of approaches)
      for (const side of [-1, 1])
        corners.push([at[0] - side * uz * half, at[1] + side * ux * half]);
    const hull = convexHull(corners);
    if (hull.length >= 3) polygons.push(hull);
  }
  return polygons;
}
