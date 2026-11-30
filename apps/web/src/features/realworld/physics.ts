import RBush from "rbush";
import { SurveyContact } from "./survey-contact";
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

export function inside([x, z]: XY, ring: XY[]) {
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
  private surveys = new Map<Collider, SurveyContact>();

  constructor(shapes: Collider[]) {
    this.index.load(
      shapes.map((shape) => {
        if (shape.roofField)
          this.surveys.set(shape, new SurveyContact(shape.roofField.triangles));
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

  private surface(shape: Collider, x: number, z: number, radius: number) {
    return (
      shape.top - (this.surveys.get(shape)?.minimumDrop(x, z, radius) ?? 0)
    );
  }

  /** Highest intersecting roof when initially placing a drone in a loaded window. */
  clearSpawnHeight(x: number, z: number, requested: number) {
    let y = requested;
    const candidates = this.index
      .search(box(x, z, 0.6))
      .sort((a, b) => a.shape.top - b.shape.top);
    for (const { shape } of candidates) {
      const top = this.surface(shape, x, z, 0.6);
      if (y - 0.15 >= top || y + 0.16 <= shape.bottom) continue;
      if (this.overlaps(shape, x, z, 0.6)) y = top + 1;
    }
    return y;
  }

  blocked(x: number, z: number, floor: number, head: number, radius: number) {
    for (const { shape } of this.index.search(box(x, z, radius))) {
      if (floor >= shape.top || head <= shape.bottom) continue;
      if (
        this.overlaps(shape, x, z, radius) &&
        floor < this.surface(shape, x, z, radius)
      )
        return true;
    }
    return false;
  }

  private overlaps(shape: Collider, x: number, z: number, radius: number) {
    const at: XY = [x, z];
    if (
      inside(at, shape.rings[0]) &&
      !shape.rings.slice(1).some((ring) => inside(at, ring))
    )
      return true;
    return shape.rings.some((ring) =>
      ring.some((a, i) => {
        const [nx, nz] = closest(at, a, ring[(i + 1) % ring.length]);
        return (nx - x) ** 2 + (nz - z) ** 2 < radius ** 2;
      }),
    );
  }
}

export function roadSpawn(
  roads: Road[],
  at: XY,
  driving: boolean,
  rightHandTraffic = false,
) {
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
        const reverse = driving && road.oneway === -1;
        const yaw =
          Math.atan2(b[0] - a[0], a[1] - b[1]) + (reverse ? Math.PI : 0);
        const laneOffset =
          driving &&
          rightHandTraffic &&
          road.width &&
          road.lanes &&
          road.lanes >= 2
            ? road.width * (0.5 - 0.5 / road.lanes)
            : 0;
        result = {
          at: [
            next[0] + Math.cos(yaw) * laneOffset,
            next[1] + Math.sin(yaw) * laneOffset,
          ],
          yaw,
        };
      }
    }
  }
  return result;
}
