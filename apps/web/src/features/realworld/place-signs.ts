import RBush from "rbush";
import { closest, inside } from "./physics";
import type { Road, Collider } from "./geometry";
import type { ScenePlace } from "./places";
import type { XY } from "./geo";

export type Sign = {
  name: string;
  at: XY;
  tangent: XY;
  width: number;
  y: number;
  kind: "building" | "shop";
};
type Foot = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  shape: Collider;
};
type Street = Omit<Foot, "shape"> & { a: XY; b: XY };

/** Only an exact building id or a uniquely contained commercial POI can supply a name. */
export function placeSigns(
  places: ScenePlace[],
  buildings: Collider[],
  roads: Road[],
  ground: (x: number, z: number) => number,
) {
  const feet = new RBush<Foot>();
  const footprints: Foot[] = buildings
    .filter((b) => b.rings[0]?.length >= 3)
    .map((shape) => {
      const xs = shape.rings[0].map((p) => p[0]),
        zs = shape.rings[0].map((p) => p[1]);
      return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...zs),
        maxY: Math.max(...zs),
        shape,
      };
    });
  feet.load(footprints);
  const segments: Street[] = [];
  for (const road of roads)
    if (road.drive && !road.bridge && road.kind !== "motorway")
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1],
          b = road.points[i];
        segments.push({
          a,
          b,
          minX: Math.min(a[0], b[0]),
          maxX: Math.max(a[0], b[0]),
          minY: Math.min(a[1], b[1]),
          maxY: Math.max(a[1], b[1]),
        });
      }
  const streetIndex = new RBush<Street>().load(segments);
  const names = new Map<Collider, ScenePlace[]>();
  for (const p of places) {
    if (!["building", "shop", "food", "cafe"].includes(p.kind)) continue;
    const { x, z } = p;
    const matches = feet
      .search({ minX: x, maxX: x, minY: z, maxY: z })
      .filter(({ shape }) =>
        p.kind === "building"
          ? !!p.recordId && p.recordId === shape.sourceId
          : inside([x, z], shape.rings[0]) &&
            !shape.rings.slice(1).some((r) => inside([x, z], r)),
      );
    if (matches.length !== 1) continue;
    const b = matches[0].shape;
    names.set(b, [...(names.get(b) ?? []), p]);
  }
  const result: Sign[] = [];
  for (const [building, entries] of names) {
    const p =
      entries.find((p) => p.kind === "building") ??
      (entries.length === 1 ? entries[0] : undefined);
    if (!p) continue;
    const ring = building.rings[0];
    let nearest = 70,
      sign: Sign | undefined;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b[0] - a[0],
        dz = b[1] - a[1],
        len = Math.hypot(dx, dz);
      if (len < 3) continue;
      const x = (a[0] + b[0]) / 2,
        z = (a[1] + b[1]) / 2;
      const ux = dx / len,
        uz = dz / len;
      for (const road of streetIndex.search({
        minX: x - nearest,
        maxX: x + nearest,
        minY: z - nearest,
        maxY: z + nearest,
      })) {
        const [rx, rz] = closest([x, z], road.a, road.b),
          d = Math.hypot(rx - x, rz - z);
        if (d >= nearest || d < 1) continue;
        const facing = ((rx - x) * -uz + (rz - z) * ux) / d;
        if (Math.abs(facing) < 0.6) continue;
        const side = Math.sign(facing);
        const at: XY = [x - 0.1 * uz * side, z + 0.1 * ux * side];
        if (inside(at, ring)) continue;
        const floor = ground(...at),
          y = Math.min(floor + 3.15, building.top - 0.7);
        if (y < floor + 2.0 || building.bottom > y - 0.4) continue;
        nearest = d;
        sign = {
          name: p.name,
          at,
          tangent: [ux * side, uz * side],
          width: Math.min(len - 0.4, Math.max(2, p.name.length * 0.17), 8),
          y,
          kind: p.kind === "building" ? "building" : "shop",
        };
      }
    }
    if (sign) result.push(sign);
  }
  return result
    .sort((a, b) => Math.hypot(...a.at) - Math.hypot(...b.at))
    .slice(0, 96);
}
