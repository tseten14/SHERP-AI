import RBush from "rbush";
import { clamp, type XY } from "./geo";
import type { Collider, Road } from "./geometry";

type Box = { minX: number; minY: number; maxX: number; maxY: number };
type Item = Box & { shape: Collider };
const box = (x: number, z: number, pad: number): Box => ({
  minX: x - pad,
  minY: z - pad,
  maxX: x + pad,
  maxY: z + pad,
});

export function closest([x, z]: XY, a: XY, b: XY): XY {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const t = clamp(
    ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1),
    0,
    1,
  );
  return [a[0] + t * dx, a[1] + t * dz];
}

function inside([x, z]: XY, ring: XY[]) {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i],
      [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az))
      result = !result;
  }
  return result;
}

export class Physics {
  private index = new RBush<Item>();

  constructor(shapes: Collider[]) {
    this.index.load(
      shapes.map((shape) => {
        const bounds = {
          minX: Infinity,
          maxX: -Infinity,
          minY: Infinity,
          maxY: -Infinity,
        };
        for (const [x, z] of shape.rings[0]) {
          bounds.minX = Math.min(bounds.minX, x);
          bounds.maxX = Math.max(bounds.maxX, x);
          bounds.minY = Math.min(bounds.minY, z);
          bounds.maxY = Math.max(bounds.maxY, z);
        }
        return { ...bounds, shape };
      }),
    );
  }

  blocked(x: number, z: number, floor: number, head: number, radius: number) {
    for (const { shape } of this.index.search(box(x, z, radius))) {
      if (floor >= shape.top || head <= shape.bottom) continue;
      const at: XY = [x, z];
      if (
        inside(at, shape.rings[0]) &&
        !shape.rings.slice(1).some((ring) => inside(at, ring))
      )
        return true;
      if (
        shape.rings.some((ring) =>
          ring.some((a, i) => {
            const [nx, nz] = closest(at, a, ring[(i + 1) % ring.length]);
            return (nx - x) ** 2 + (nz - z) ** 2 < radius ** 2;
          }),
        )
      )
        return true;
    }
    return false;
  }
}

export function roadSpawn(roads: Road[], at: XY, driving: boolean) {
  let best = Infinity;
  let result = { at, yaw: 0 };
  for (const road of roads) {
    if (driving && !road.drive) continue;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1],
        b = road.points[i],
        next = closest(at, a, b);
      const d = (next[0] - at[0]) ** 2 + (next[1] - at[1]) ** 2;
      if (d < best) {
        best = d;
        result = { at: next, yaw: Math.atan2(b[0] - a[0], a[1] - b[1]) };
      }
    }
  }
  return result;
}
