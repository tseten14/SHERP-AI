import type { XY } from "./geo";

export function nextWindow(at: XY, ahead: XY, radius: number): XY | undefined {
  const [x, z] = at,
    [nx, nz] = ahead;
  if (
    Math.max(Math.abs(nx), Math.abs(nz)) < radius * 0.68 &&
    Math.max(Math.abs(x), Math.abs(z)) < radius * 0.55
  )
    return;
  const dx = nx - x,
    dz = nz - z;
  const length = Math.hypot(dx, dz);
  if (
    length < 0.1 ||
    (x * dx + z * dz < 0 &&
      Math.max(Math.abs(nx), Math.abs(nz)) < radius * 0.78)
  )
    return;
  return [x + (dx / length) * radius * 0.28, z + (dz / length) * radius * 0.28];
}

// Clip each leg before tessellation, preserving disconnected passes through the same window.
export function clipRoute(points: XY[], size: number): XY[][] {
  const chunks: XY[][] = [];
  let current: XY[] | undefined;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    let enter = 0,
      exit = 1;
    for (const axis of [0, 1] as const) {
      const delta = b[axis] - a[axis];
      if (!delta) {
        if (Math.abs(a[axis]) > size) exit = -1;
        continue;
      }
      const lo = (-size - a[axis]) / delta,
        hi = (size - a[axis]) / delta;
      enter = Math.max(enter, Math.min(lo, hi));
      exit = Math.min(exit, Math.max(lo, hi));
    }
    if (enter >= exit) {
      current = undefined;
      continue;
    }
    const point = (t: number): XY => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
    ];
    if (!current || enter > 0) {
      current = [point(enter)];
      chunks.push(current);
    }
    current.push(point(exit));
    if (exit < 1) current = undefined;
  }
  return chunks;
}
