import type { XY } from "./geo";
import type { ContextPoint } from "./population-sites";

type Approach = {
  b: XY;
  drive: boolean;
  level: number;
  to: string;
};

// The simulation uses a fixed cycle with three seconds of clearance between phases.
export function signalAspect(seconds: number, dx: number, dz: number) {
  const offset = Math.abs(dx) > Math.abs(dz) ? 0 : 24;
  const phase = (seconds + offset) % 48;
  return phase < 18 ? "green" : phase < 21 ? "amber" : "red";
}

export const trafficCell = (x: number, z: number) =>
  Math.floor(x / 16) + "/" + Math.floor(z / 16);

/** Match every mapped light to a single eligible drivable vertex. */
export function signalizedRoadNodes<E extends Approach>(
  signals: readonly ContextPoint[],
  edges: readonly E[],
  canUse: (edge: E) => boolean,
) {
  const buckets = new Map<
    string,
    { x: number; z: number; distanceSq: number; node?: string }[]
  >();
  const radius = 8;
  const corners = [-radius, radius];
  for (const { category, x, z } of signals) {
    if (!/traffic[_ ]signals?|traffic light/i.test(category)) continue;
    const key = trafficCell(x, z);
    let lights = buckets.get(key);
    if (!lights) buckets.set(key, (lights = []));
    lights.push({ x, z, distanceSq: radius ** 2 });
  }
  if (buckets.size === 0) return;

  // Nearby shape vertices and mapped crosswalks do not create separate lights.
  const visited = new Set<string>();
  for (const edge of edges) {
    if (!edge.drive || edge.level !== 0 || visited.has(edge.to) || !canUse(edge))
      continue;
    visited.add(edge.to);
    const [x, z] = edge.b;
    for (const dx of corners) {
      for (const dz of corners) {
        for (const light of buckets.get(trafficCell(x + dx, z + dz)) ?? []) {
          const distanceSq = (light.x - x) ** 2 + (light.z - z) ** 2;
          if (distanceSq < light.distanceSq) {
            light.distanceSq = distanceSq;
            light.node = edge.to;
          }
        }
      }
    }
  }
  const controlled = new Set<string>();
  for (const lights of buckets.values())
    for (const light of lights)
      if (light.node) controlled.add(light.node);
  return controlled;
}
