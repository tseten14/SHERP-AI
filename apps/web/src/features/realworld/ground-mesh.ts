import { surfaceAt, type SurfaceGrid } from "./terrain";
import type { XY } from "./geo";

export const roadLift = 0.075;

export type Point3 = [number, number, number];

export function pavedContact(
  point: XY,
  terrainHeight: number,
  meshes: Iterable<number[]>,
) {
  const [x, z] = point;
  let height = terrainHeight;
  let up: Point3 = [0, 1, 0];
  for (const positions of meshes) {
    for (let i = 0; i < positions.length; i += 9) {
      const ax = positions[i],
        ay = positions[i + 1],
        az = positions[i + 2];
      const bx = positions[i + 3],
        bz = positions[i + 5];
      const cx = positions[i + 6],
        cz = positions[i + 8];
      if (
        x < Math.min(ax, bx, cx) ||
        x > Math.max(ax, bx, cx) ||
        z < Math.min(az, bz, cz) ||
        z > Math.max(az, bz, cz)
      )
        continue;
      const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (Math.abs(det) < 1e-7) continue;
      const u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / det;
      const v = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / det;
      if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue;
      const by = positions[i + 4] - ay,
        cy = positions[i + 7] - ay;
      const y = ay + u * by + v * cy;
      // A terrain-level point below a bridge belongs to the ground, not the deck.
      if (y <= height || y > terrainHeight + 0.2) continue;
      height = y;
      up = [
        (cy * (bz - az) - by * (cz - az)) / det,
        1,
        (by * (cx - ax) - cy * (bx - ax)) / det,
      ];
    }
  }
  return { height, up };
}

function clip(points: XY[], signedDistance: (p: XY) => number) {
  const result: XY[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const da = signedDistance(a),
      db = signedDistance(b);
    if (da >= 0) result.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return result;
}

/** Split mapped ground surfaces at the same cell edges and diagonals as the terrain mesh. */
export function drapeTriangle(
  grid: SurfaceGrid,
  a: Point3,
  b: Point3,
  c: Point3,
  offset: number,
  emit: (a: Point3, b: Point3, c: Point3) => void,
) {
  const triangle: XY[] = [
    [a[0], a[2]],
    [b[0], b[2]],
    [c[0], c[2]],
  ];
  const { size, steps } = grid,
    step = (size * 2) / steps;
  const cell = (value: number) => Math.floor((value + size) / step);
  const minX = Math.max(0, cell(Math.min(a[0], b[0], c[0])));
  const maxX = Math.min(steps - 1, cell(Math.max(a[0], b[0], c[0])));
  const minZ = Math.max(0, cell(Math.min(a[2], b[2], c[2])));
  const maxZ = Math.min(steps - 1, cell(Math.max(a[2], b[2], c[2])));
  const point = ([x, z]: XY): Point3 => [x, surfaceAt(grid, x, z) + offset, z];
  for (let iz = minZ; iz <= maxZ; iz++) {
    const z = -size + iz * step;
    const row = clip(
      clip(triangle, (p) => p[1] - z),
      (p) => z + step - p[1],
    );
    if (row.length < 3) continue;
    for (let ix = minX; ix <= maxX; ix++) {
      const x = -size + ix * step;
      const inCell = clip(
        clip(row, (p) => p[0] - x),
        (p) => x + step - p[0],
      );
      if (inCell.length < 3) continue;
      const diagonal = x + z + step;
      for (const side of [-1, 1]) {
        const polygon = clip(inCell, (p) => side * (p[0] + p[1] - diagonal));
        if (polygon.length < 3) continue;
        const first = polygon[0];
        for (let i = 1; i < polygon.length - 1; i++) {
          const q = polygon[i],
            r = polygon[i + 1];
          const det =
            (q[0] - first[0]) * (r[1] - first[1]) -
            (q[1] - first[1]) * (r[0] - first[0]);
          if (Math.abs(det) > 1e-7) emit(point(first), point(q), point(r));
        }
      }
    }
  }
}

export type Paving =
  "road-concrete" | "concrete" | "pavers" | "brick-paving" | "gravel";
export type WalkFinish = Paving | "road" | "path";

export function walkFinish(
  surface: string,
  kind: string,
  drive = false,
): WalkFinish {
  if (
    /^(gravel|fine_gravel|compacted|ground|dirt|earth|sand|unpaved|woodchips)$/.test(
      surface,
    )
  )
    return "gravel";
  if (surface === "brick" || surface === "sett:brick") return "brick-paving";
  if (/^(paving_stones|sett|cobblestone)(:|$)/.test(surface)) return "pavers";
  if (/^concrete(:|$)/.test(surface))
    return drive ? "road-concrete" : "concrete";
  if (surface === "asphalt" || drive) return "road";
  return /^(sidewalk|footway|pedestrian)$/.test(kind) ? "concrete" : "path";
}
