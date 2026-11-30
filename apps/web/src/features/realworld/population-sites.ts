import RBush from "rbush";
import type { ParkingArea, Road } from "./geometry";
import type { XY } from "./geo";
import { Physics, closest } from "./physics";
import { seed } from "./population";

export type ParkingSite = {
  id: string;
  x: number;
  z: number;
  dx: number;
  dz: number;
  deck: number;
  source: "parking area" | "tagged curb";
};
export type ContextPoint = {
  x: number;
  z: number;
  category: string;
  id?: string;
};

function offsetPath(points: XY[], distance: number): XY[] {
  return points.map(([x, z], i) => {
    const a = points[Math.max(0, i - 1)],
      b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz) || 1;
    return [x - (dz / l) * distance, z + (dx / l) * distance];
  });
}

function inside([x, z]: XY, ring: XY[]) {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i],
      [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      result = !result;
  }
  return result;
}
function intersection(a: XY, b: XY, c: XY, d: XY) {
  const cross = (u: XY, v: XY, p: XY) =>
    (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]);
  return (
    cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0
  );
}

export function expandSidewalks(roads: Road[], physics: Physics) {
  const available = roads.filter(
    (r) =>
      !r.ambientClosed && !r.drive && /sidewalk|footway/.test(r.kind ?? ""),
  );
  const walkSamples = new Map<string, XY[]>();
  const key = (x: number, z: number) =>
    Math.floor(x / 12) + "/" + Math.floor(z / 12);
  for (const path of available)
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1],
        b = path.points[i],
        n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8));
      for (let j = 0; j <= n; j++) {
        const p: XY = [
            a[0] + ((b[0] - a[0]) * j) / n,
            a[1] + ((b[1] - a[1]) * j) / n,
          ],
          k = key(...p);
        if (!walkSamples.has(k)) walkSamples.set(k, []);
        walkSamples.get(k)!.push(p);
      }
    }
  const derived: Road[] = [];
  for (const road of roads) {
    if (
      !road.drive ||
      road.ambientClosed ||
      !road.sidewalk ||
      !/^(both|yes|left|right)$/.test(road.sidewalk) ||
      /motorway|trunk/.test(road.kind ?? "")
    )
      continue;
    const sides =
      road.sidewalk === "left"
        ? [-1]
        : road.sidewalk === "right"
          ? [1]
          : [-1, 1];
    for (const side of sides) {
      const points = offsetPath(
        road.points,
        side * ((road.width ?? 6) / 2 + 1.2),
      );
      let retained: XY[] = [];
      let first = 0;
      const append = () => {
        if (retained.length > 1)
          derived.push({
            ...road,
            points: retained,
            deckProfile: road.deckProfile?.slice(
              first,
              first + retained.length,
            ),
            drive: false,
            kind: "inferred_sidewalk",
            aadt: undefined,
            commercial: undefined,
            speedLimit: undefined,
            id: (road.id ?? "road") + "/walk/" + side,
            oneway: 0,
            parkingSide: undefined,
            ambientClosed: false,
          });
        retained = [];
      };
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i];
        const n = Math.max(
          1,
          Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4),
        );
        let conflict = false;
        for (let j = 0; j <= n && !conflict; j++) {
          const x = a[0] + ((b[0] - a[0]) * j) / n,
            z = a[1] + ((b[1] - a[1]) * j) / n;
          conflict = physics.blocked(x, z, -Infinity, Infinity, 0.35);
          for (const dx of [-4, 0, 4])
            for (const dz of [-4, 0, 4])
              if (
                walkSamples
                  .get(key(x + dx, z + dz))
                  ?.some((p) => Math.hypot(p[0] - x, p[1] - z) < 3.8)
              )
                conflict = true;
        }
        if (conflict) {
          append();
          continue;
        }
        if (!retained.length) {
          first = i - 1;
          retained.push(a);
        }
        retained.push(b);
      }
      append();
    }
  }
  return derived;
}

/** Keep modeled parking clear of travel lanes, driveway mouths and mapped walking routes. */
function accessIndex(roads: Road[]) {
  type Corridor = {
    a: XY;
    b: XY;
    road: Road;
    segment: number;
    width: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
  const index = new RBush<Corridor>(),
    items: Corridor[] = [];
  for (const road of roads) {
    if (road.layer || road.bridge) continue;
    const width = (road.width ?? (road.drive ? 4 : 1.8)) / 2;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1],
        b = road.points[i];
      items.push({
        a,
        b,
        road,
        segment: i,
        width,
        minX: Math.min(a[0], b[0]) - width,
        minY: Math.min(a[1], b[1]) - width,
        maxX: Math.max(a[0], b[0]) + width,
        maxY: Math.max(a[1], b[1]) + width,
      });
    }
  }
  index.load(items);
  return (p: XY, dx: number, dz: number, road?: Road, segment?: number) => {
    const candidates = index.search({
      minX: p[0] - 3,
      minY: p[1] - 3,
      maxX: p[0] + 3,
      maxY: p[1] + 3,
    });
    return candidates.some((c) => {
      if (c.road === road && c.segment === segment) return false;
      const q = closest(p, c.a, c.b),
        x = q[0] - p[0],
        z = q[1] - p[1],
        distance = Math.hypot(x, z);
      if (distance < 0.001) return true;
      // Project the half-extents of the body onto the separation direction.
      const extent = c.road.drive
        ? 2.95
        : (2.95 * Math.abs(dx * x + dz * z)) / distance +
          (1.25 * Math.abs(dx * z - dz * x)) / distance;
      return distance < c.width + extent;
    });
  };
}

export function parkingSites(
  areas: ParkingArea[],
  roads: Road[],
  physics: Physics,
) {
  const sites: ParkingSite[] = [];
  const obstructsAccess = accessIndex(roads);
  for (const area of areas) {
    const ring = area.rings[0];
    if (!ring || ring.length < 3) continue;
    let dx = 1,
      dz = 0,
      longest = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > longest) {
        dx = (b[0] - a[0]) / len;
        dz = (b[1] - a[1]) / len;
        longest = len;
      }
    }
    if (longest < 5) continue;
    const origin = ring[0],
      along = ring.map(([x, z]) => (x - origin[0]) * dx + (z - origin[1]) * dz),
      across = ring.map(
        ([x, z]) => -(x - origin[0]) * dz + (z - origin[1]) * dx,
      );
    const minU = Math.min(...along),
      maxU = Math.max(...along),
      minV = Math.min(...across),
      maxV = Math.max(...across);
    const project = (u: number, v: number): XY => [
      origin[0] + u * dx - v * dz,
      origin[1] + u * dz + v * dx,
    ];
    let visited = 0,
      accepted = 0;
    for (
      let v = minV + 3.6;
      v + 3 <= maxV && visited < 2400 && accepted < 120;
      v += 11
    ) {
      for (
        let u = minU + 1.7;
        u + 1.5 <= maxU && visited++ < 2400 && accepted < 120;
        u += 3.1
      ) {
        const p = project(u, v),
          corners = [
            project(u - 1.25, v - 2.95),
            project(u + 1.25, v - 2.95),
            project(u + 1.25, v + 2.95),
            project(u - 1.25, v + 2.95),
          ];
        if (
          !corners.every(
            (c) =>
              inside(c, ring) &&
              area.rings.slice(1).every((h) => !inside(c, h)) &&
              !physics.blocked(...c, -Infinity, Infinity, 0.25),
          )
        )
          continue;
        if (physics.blocked(...p, -Infinity, Infinity, 2.1)) continue;
        if (
          area.rings.some((r) =>
            r.some(
              (a, i) =>
                inside(a, corners) ||
                corners.some((c, j) =>
                  intersection(
                    c,
                    corners[(j + 1) % 4],
                    a,
                    r[(i + 1) % r.length],
                  ),
                ),
            ),
          )
        )
          continue;
        if (obstructsAccess(p, -dz, dx)) continue;
        const id = area.id + "/" + visited;
        const sign = seed(id) > 0.5 ? 1 : -1;
        sites.push({
          id,
          x: p[0],
          z: p[1],
          dx: -dz * sign,
          dz: dx * sign,
          deck: 0,
          source: "parking area",
        });
        accepted++;
      }
    }
  }
  for (const road of roads) {
    if (
      road.ambientClosed ||
      !road.drive ||
      !road.parkingSide ||
      road.bridge ||
      road.layer ||
      /motorway|trunk/.test(road.kind ?? "")
    )
      continue;
    const sides =
      road.parkingSide === "left"
        ? [-1]
        : road.parkingSide === "right"
          ? [1]
          : [-1, 1];
    const laneCount = road.lanes ?? (road.oneway ? 1 : 2);
    if ((road.width ?? 0) < 2.65 * laneCount + 1.9 * sides.length) continue;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1],
        b = road.points[i],
        len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 22) continue;
      const dx = (b[0] - a[0]) / len,
        dz = (b[1] - a[1]) / len;
      for (const side of sides)
        for (let d = 9; d < len - 9; d += 8) {
          const offset = (road.width ?? 7) * 0.5 - 0.9;
          const x = a[0] + dx * d - dz * side * offset,
            z = a[1] + dz * d + dx * side * offset;
          if (
            physics.blocked(x, z, -Infinity, Infinity, 2.8) ||
            obstructsAccess([x, z], dx, dz, road, i)
          )
            continue;
          sites.push({
            id: (road.id ?? "curb") + "/" + i + "/" + side + "/" + d,
            x,
            z,
            dx: dx * (road.oneway || side),
            dz: dz * (road.oneway || side),
            deck: 0,
            source: "tagged curb",
          });
        }
    }
  }
  return sites;
}
