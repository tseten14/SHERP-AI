import RBush from "rbush";
import type { Coord, WorldFeature, XY } from "./geo";

type Segment = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  a: XY;
  b: XY;
  name: string;
};
type V = [number, number, number];
const norm = (name: string) => name.toLowerCase().replace(/\./g, "").trim();
export class MappedFrontages {
  private readonly streets = new RBush<Segment>();
  constructor(features: WorldFeature[], project: (p: Coord) => XY) {
    const segments: Segment[] = [];
    for (const { geometry: g, properties: p } of features) {
      if (!p.drive || !p.name) continue;
      const lines =
        g.type === "LineString"
          ? [g.coordinates]
          : g.type === "MultiLineString"
            ? g.coordinates
            : [];
      for (const line of lines)
        for (let i = 1; i < line.length; i++) {
          const a = project(line[i - 1] as Coord),
            b = project(line[i] as Coord);
          segments.push({
            minX: Math.min(a[0], b[0]),
            minY: Math.min(a[1], b[1]),
            maxX: Math.max(a[0], b[0]),
            maxY: Math.max(a[1], b[1]),
            a,
            b,
            name: norm(p.name),
          });
        }
    }
    this.streets.load(segments);
  }
  /** A clockwise exterior edge faces a nearby, approximately parallel named street. */
  fronts(a: XY, b: XY, street?: string) {
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz);
    if (length < 4.8 || length > 95) return false;
    const x = (a[0] + b[0]) * 0.5,
      z = (a[1] + b[1]) * 0.5;
    const wanted = street ? norm(street) : undefined;
    for (const s of this.streets.search({
      minX: x - 31,
      minY: z - 31,
      maxX: x + 31,
      maxY: z + 31,
    })) {
      if (wanted && wanted !== s.name) continue;
      const sx = s.b[0] - s.a[0],
        sz = s.b[1] - s.a[1],
        den = sx * sx + sz * sz;
      if (den < 1 || (dx * sx + dz * sz) ** 2 < 0.65 * length * length * den)
        continue;
      const t = Math.max(
        0,
        Math.min(1, ((x - s.a[0]) * sx + (z - s.a[1]) * sz) / den),
      );
      const vx = s.a[0] + t * sx - x,
        vz = s.a[1] + t * sz - z;
      const dist = Math.hypot(vx, vz);
      if (
        dist <= 31 &&
        dist > 1.5 &&
        -dz * vx + dx * vz >= 0.84 * length * dist
      )
        return true;
    }
    return false;
  }
}

/** Shallow continuous transoms and metal reveals supported by actual street
 * orientation. These describe a plausible shopfront, not a surveyed facade. */
export function shopfront(
  a: XY,
  b: XY,
  bottom: number,
  eaves: number,
  draw: (a: V, b: V, c: V, color: string) => void,
  variation = 0,
) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    len = Math.hypot(dx, dz),
    tall = Math.min(3.65, eaves - bottom - 0.45);
  if (tall < 2.4 || len < 4.8) return;
  const u = dx / len,
    v = dz / len;
  const point = (s: number, y: number, depth: number): V => [
    a[0] + s * u - v * depth,
    bottom + y,
    a[1] + s * v + u * depth,
  ];
  const quad = (p: V, q: V, r: V, s: V, color: string) => {
    draw(p, q, r, color);
    draw(p, r, s, color);
  };
  const rect = (
    l: number,
    r: number,
    y: number,
    h: number,
    d: number,
    c: string,
  ) => quad(point(l, y, d), point(r, y, d), point(r, h, d), point(l, h, d), c);
  const start = 0.3,
    end = len - 0.3;
  // Glazing remains the view-dependent storefront material below these trims.
  rect(start, end, tall - 0.48, tall - 0.41, 0.105, "#42433e");
  rect(start, end, 0.36, 0.49, 0.085, "#77766b");
  rect(start, end, tall, tall + 0.25, 0.23, "#8f8b7b");
  quad(
    point(start, tall, 0.04),
    point(end, tall, 0.04),
    point(end, tall, 0.23),
    point(start, tall, 0.23),
    "#5a5a52",
  );
  const bays = Math.max(2, Math.round((end - start) / 1.65));
  for (let i = 0; i <= bays; i++) {
    const x = start + ((end - start) * i) / bays;
    rect(x - 0.041, x + 0.041, 0.48, tall, 0.1, "#46473f");
  }

  // Fabric slopes, valances and closed end caps. Split long fronts into
  // separate tenancies. The source ID keeps the finish stable across rebases.
  if (tall < 3 || variation < 0.15) return;
  const fabric = ["#215554", "#884334", "#26455b", "#805e32", "#3b503b"][
    Math.floor(variation * 5) % 5
  ];
  const count = Math.ceil((end - start) / 6);
  const span = (end - start) / count;
  for (let i = 0; i < count; i++) {
    const l = start + span * i + 0.09,
      r = l + span - 0.18;
    const high = tall - 0.12,
      low = high - 0.44;
    const back = (x: number) => point(x, high, 0.14);
    const lip = (x: number) => point(x, low, 1.08);
    quad(back(l), back(r), lip(r), lip(l), fabric);
    rect(l, r, low - 0.21, low, 1.08, fabric);
    rect(l, r, low - 0.2, low - 0.165, 1.09, "#d5c5a3");
    for (const x of [l, r]) draw(back(x), lip(x), point(x, low, 0.14), fabric);
  }
}
