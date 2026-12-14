import { readFile } from "node:fs/promises";
import type { MultiPolygon, Polygon } from "geojson";
import { mercator, type Bounds } from "./usgs-ept.ts";

type Point = [x: number, y: number, z: number];
type Footprint = Polygon | MultiPolygon;
type XY = readonly [number, number];

export async function readLas(
  path: string,
  add: (point: Point, classification: number, first: boolean) => void,
) {
  const bytes = await readFile(path);
  if (bytes.length < 227 || bytes.toString("ascii", 0, 4) !== "LASF")
    throw Error("Expected uncompressed LAS: " + path);
  const start = bytes.readUInt32LE(96);
  const format = bytes.readUInt8(104);
  const length = bytes.readUInt16LE(105);
  const legacyCount = bytes.readUInt32LE(107);
  const count =
    bytes[25] === 4 && legacyCount === 0
      ? Number(bytes.readBigUInt64LE(247))
      : legacyCount;
  if (format > 10 || length < 20 || start + count * length > bytes.length)
    throw Error("Unsupported or truncated LAS: " + path);
  const scales = [131, 139, 147].map((offset) => bytes.readDoubleLE(offset));
  const origins = [155, 163, 171].map((offset) => bytes.readDoubleLE(offset));
  for (let i = start; i < start + count * length; i += length) {
    const flags = bytes[i + 15];
    const value = format >= 6 ? bytes[i + 16] : flags;
    if (format >= 6 ? (flags & 12) !== 0 : (value & 128) !== 0) continue;
    const classification = format >= 6 ? value : value & 31;
    add(
      [
        bytes.readInt32LE(i) * scales[0] + origins[0],
        bytes.readInt32LE(i + 4) * scales[1] + origins[1],
        bytes.readInt32LE(i + 8) * scales[2] + origins[2],
      ],
      classification,
      (bytes[i + 14] & (format >= 6 ? 15 : 7)) === 1,
    );
  }
}

function inside(point: Point, ring: XY[]) {
  const [x, y] = point;
  let contained = false;
  for (let i = 0, previous = ring.length - 1; i < ring.length; previous = i++) {
    const [ax, ay] = ring[previous];
    const [bx, by] = ring[i];
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay))
      contained = !contained;
  }
  return contained;
}

function awayFromEdge([x, y]: Point, rings: XY[][]) {
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1];
      const [bx, by] = ring[i];
      const dx = bx - ax;
      const dy = by - ay;
      const length = dx * dx + dy * dy;
      if (!length) continue;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length),
      );
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < 0.8) return false;
    }
  }
  return true;
}

function percentile(sorted: number[], level: number) {
  return sorted[Math.round((sorted.length - 1) * level)];
}

export function roofHeight(roof: number[], ground: number[]) {
  if (roof.length < 8 || ground.length < 8) return;
  roof.sort((a, b) => a - b);
  ground.sort((a, b) => a - b);
  // Subtract local ground to remove terrain elevation. Reject broad returns below.
  const height = percentile(roof, 0.5) - percentile(ground, 0.5);
  const roofSpread = percentile(roof, 0.9) - percentile(roof, 0.1);
  const groundSpread = percentile(ground, 0.9) - percentile(ground, 0.1);
  if (
    height < 2 ||
    height > 125 ||
    groundSpread > 4 ||
    roofSpread > Math.max(4, height * 0.5)
  )
    return;
  return {
    height_m: Math.round(height * 10) / 10,
    roof_points: roof.length,
    ground_cells: ground.length,
    roof_spread_m: Math.round(roofSpread * 10) / 10,
    ground_spread_m: Math.round(groundSpread * 10) / 10,
  };
}

const cellSize = 4;
export class HeightSamples {
  readonly counts: Record<number, number> = {};
  private roof = new Map<string, Point[]>();
  private ground = new Map<string, { sum: number; count: number }>();
  private projectedBounds: [number, number, number, number];
  private metresPerZ: number;

  constructor(bounds: Bounds, metresPerZ: number) {
    this.projectedBounds = [
      ...mercator(bounds.slice(0, 2)),
      ...mercator(bounds.slice(2)),
    ];
    this.metresPerZ = metresPerZ;
  }

  add(point: Point, classification: number, first: boolean) {
    const [x, y, z] = point;
    const [west, south, east, north] = this.projectedBounds;
    if (x < west - 50 || x > east + 50 || y < south - 50 || y > north + 50)
      return;
    this.counts[classification] = (this.counts[classification] ?? 0) + 1;
    if (
      classification !== 2 &&
      classification !== 6 &&
      !(classification === 1 && first)
    )
      return;
    const key = Math.floor(x / cellSize) + "/" + Math.floor(y / cellSize);
    const metres = z * this.metresPerZ;
    if (classification === 2) {
      const entry = this.ground.get(key) ?? { sum: 0, count: 0 };
      entry.sum += metres;
      entry.count++;
      this.ground.set(key, entry);
    } else {
      const points = this.roof.get(key) ?? [];
      points.push([x, y, metres]);
      this.roof.set(key, points);
    }
  }

  estimate(geometry: Footprint) {
    const multi =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.coordinates;
    const polygons = multi.map((rings) =>
      rings.map((ring) => ring.map(mercator)),
    );
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity;
    for (const [shell] of polygons)
      for (const [x, y] of shell) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
    const roof: number[] = [];
    let roofCells = 0;
    for (
      let col = Math.floor(left / cellSize);
      col <= Math.floor(right / cellSize);
      col++
    ) {
      for (
        let row = Math.floor(bottom / cellSize);
        row <= Math.floor(top / cellSize);
        row++
      ) {
        const previous = roof.length;
        for (const point of this.roof.get(col + "/" + row) ?? []) {
          if (
            polygons.some(
              ([shell, ...holes]) =>
                inside(point, shell) &&
                !holes.some((ring) => inside(point, ring)) &&
                awayFromEdge(point, [shell, ...holes]),
            )
          )
            roof.push(point[2]);
        }
        if (previous !== roof.length) roofCells++;
      }
    }
    if (roof.length < 8 || roofCells < 2) return;
    const centerX = (left + right) / 2;
    const centerY = (bottom + top) / 2;
    const col = Math.floor(centerX / cellSize);
    const row = Math.floor(centerY / cellSize);
    const ground: { distance: number; z: number }[] = [];
    for (let dx = -12; dx <= 12; dx++) {
      for (let dy = -12; dy <= 12; dy++) {
        const entry = this.ground.get(col + dx + "/" + (row + dy));
        if (!entry) continue;
        const distance = Math.hypot(
          (col + dx + 0.5) * cellSize - centerX,
          (row + dy + 0.5) * cellSize - centerY,
        );
        if (distance <= 48)
          ground.push({ distance, z: entry.sum / entry.count });
      }
    }
    ground.sort((a, b) => a.distance - b.distance);
    return roofHeight(
      roof,
      ground.slice(0, 16).map(({ z }) => z),
    );
  }
}
