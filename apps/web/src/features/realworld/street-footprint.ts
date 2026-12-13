import RBush from "rbush";
import { ShapeUtils, Vector2 } from "three";
import type { XY } from "./geo";
import type { Collider, Road } from "./geometry";
import type { Point3 } from "./ground-mesh";

// Intersect the offset lines of the two incident edges. A chord normal
// biases the result toward the longer edge and narrows the road on bends.
export function sectionNormal(line: XY[], i: number): XY {
  const p = line[i],
    a = line[i - 1] ?? p,
    b = line[i + 1] ?? p;
  const ax = p[0] - a[0],
    az = p[1] - a[1],
    bx = b[0] - p[0],
    bz = b[1] - p[1];
  const l = Math.hypot(ax, az),
    r = Math.hypot(bx, bz);
  if (l < 1e-6) return r < 1e-6 ? [0, 0] : [-bz / r, bx / r];
  if (r < 1e-6) return [-az / l, ax / l];
  const x = ax / l + bx / r,
    z = az / l + bz / r;
  const length = Math.hypot(x, z);
  if (length < 1e-5) return [-az / l, ax / l];
  const scale = Math.min(1.45, 2 / length) / length;
  return [-z * scale, x * scale];
}

export function offsetLine(points: XY[], meters: number): XY[] {
  return points.map(([x, z], i) => {
    const [nx, nz] = sectionNormal(points, i);
    return [x + nx * meters, z + nz * meters];
  });
}

type Patch = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  ring: XY[];
  building: boolean;
};
const side = (a: XY, b: XY, x: number, z: number) =>
  (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);

// Subtract a convex patch one edge at a time. Emit the outside piece
// immediately and carry only the inside to the next edge. Interpolating Y
// also preserves vertical curb faces, whose projected area is zero.
function subtract(polygon: Point3[], ring: XY[], out: Point3[][]) {
  const start = out.length;
  let inside = polygon;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const signed = (p: Point3) => side(a, b, p[0], p[2]);
    if (inside.every((p) => signed(p) <= 1e-6)) {
      out.length = start;
      out.push(polygon);
      return;
    }
    if (inside.every((p) => signed(p) >= -1e-6)) continue;
    const keep: Point3[] = [],
      cut: Point3[] = [];
    let p = inside.at(-1)!,
      u = signed(p);
    for (const q of inside) {
      const v = signed(q);
      if ((u > 0 && v < 0) || (u < 0 && v > 0)) {
        const t = u / (u - v);
        const hit: Point3 = [
          p[0] + (q[0] - p[0]) * t,
          p[1] + (q[1] - p[1]) * t,
          p[2] + (q[2] - p[2]) * t,
        ];
        keep.push(hit);
        cut.push(hit);
      }
      if (v >= 0) keep.push(q);
      if (v <= 0) cut.push(q);
      p = q;
      u = v;
    }
    if (cut.length >= 3) out.push(cut);
    inside = keep;
  }
}

/** Worker-only index. Never change geographic graph points to fit the artwork. */
export class StreetFootprint {
  private readonly index = new RBush<Patch>();

  constructor(roads: Road[], junctions: XY[][], buildings: Collider[]) {
    const patches: Patch[] = [];
    const add = (ring: XY[], building = false) => {
      const dir = side(ring[0], ring[1], ...ring[2]);
      if (Math.abs(dir) < 1e-7) return;
      if (dir < 0) ring.reverse();
      const xs = ring.map((p) => p[0]),
        zs = ring.map((p) => p[1]);
      patches.push({
        ring,
        building,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...zs),
        maxY: Math.max(...zs),
      });
    };
    for (const road of roads) {
      if (
        !road.drive ||
        road.bridge ||
        road.deckProfile ||
        road.deck ||
        road.layer
      )
        continue;
      const half = (road.width ?? 5) / 2;
      const left = offsetLine(road.points, half),
        right = offsetLine(road.points, -half);
      for (let i = 1; i < left.length; i++) {
        const a = left[i - 1],
          b = right[i - 1],
          c = right[i],
          d = left[i];
        if (
          side(a, b, ...c) > 0 &&
          side(b, c, ...d) > 0 &&
          side(c, d, ...a) > 0 &&
          side(d, a, ...b) > 0
        )
          add([a, b, c, d]);
        else {
          add([a, d, b]);
          add([b, d, c]);
        }
      }
    }
    for (const ring of junctions) add([...ring]);
    for (const { rings } of buildings) {
      const [outer, ...holes] = rings.map((r) =>
        r.map((p) => new Vector2(...p)),
      );
      const vertices = rings.flat();
      for (const [a, b, c] of ShapeUtils.triangulateShape(outer, holes))
        add([vertices[a], vertices[b], vertices[c]], true);
    }
    this.index.load(patches);
  }

  occupied(x: number, z: number) {
    return this.index
      .search({ minX: x, maxX: x, minY: z, maxY: z })
      .some(({ ring }) =>
        ring.every((a, i) => side(a, ring[(i + 1) % ring.length], x, z) >= 0),
      );
  }

  clip(
    a: Point3,
    b: Point3,
    c: Point3,
    emit: (a: Point3, b: Point3, c: Point3) => void,
    buildingsOnly = false,
  ) {
    const hits = this.index.search({
      minX: Math.min(a[0], b[0], c[0]),
      maxX: Math.max(a[0], b[0], c[0]),
      minY: Math.min(a[2], b[2], c[2]),
      maxY: Math.max(a[2], b[2], c[2]),
    });
    if (!hits.length) return emit(a, b, c);
    let parts = [[a, b, c]];
    for (const patch of hits) {
      if (buildingsOnly && !patch.building) continue;
      const remaining: Point3[][] = [];
      for (const part of parts) subtract(part, patch.ring, remaining);
      if (!remaining.length) return;
      parts = remaining;
    }
    for (const part of parts)
      for (let i = 2; i < part.length; i++) emit(part[0], part[i - 1], part[i]);
  }
}
