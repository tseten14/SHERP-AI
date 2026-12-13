import type { XY } from "./geo";

/** Lower rank is uploaded first. Terrain and pavement stay ahead of buildings. */
export function uploadRank(kind: string, x: number, z: number, radius = 0) {
  // A cell may cover the camera even when its centre is in the next block.
  const distance = Math.max(0, Math.hypot(x, z) - radius);
  if (kind === "terrain") return distance - 1_000_000;
  if (
    kind === "road" ||
    kind === "path" ||
    kind === "water" ||
    kind === "park" ||
    kind === "lawn" ||
    kind === "concrete" ||
    kind === "road-concrete" ||
    kind === "pavers" ||
    kind === "gravel" ||
    kind === "brick-paving" ||
    kind === "marking"
  )
    return distance - 100_000;
  return distance;
}

export function nextWindow(at: XY, ahead: XY, radius: number): XY | undefined {
  const [x, z] = at,
    [nx, nz] = ahead;
  // Start the next window before the actor reaches the loaded edge.
  if (
    Math.max(Math.abs(nx), Math.abs(nz)) < radius * 0.52 &&
    Math.max(Math.abs(x), Math.abs(z)) < radius * 0.4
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
  // Put more of the incoming window ahead of the driver, while leaving over
  // half a window of overlap for the current vehicle and its surroundings.
  const shift = radius * 0.42;
  const center: XY = [x + (dx / length) * shift, z + (dz / length) * shift];
  // Right after a swap, the predicted route can still extend beyond the next
  // edge while the driver is behind center. Rebuilding almost the same window
  // gives the driver no useful additional coverage.
  if (Math.max(Math.abs(center[0]), Math.abs(center[1])) < radius * 0.2)
    return;
  return center;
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
