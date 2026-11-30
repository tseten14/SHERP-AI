import type { WorldFeature, XY } from "./geo";

type V = [number, number, number];
type Paint = (a: V, b: V, c: V, color: string) => void;
// Pixel rectangles in the licensed atlas, converted once per emitted quad.
const atlasPatches = {
  frieze: [4, 4, 2044, 584],
  bayA: [4, 596, 474, 1696],
  bayB: [490, 596, 960, 1696],
  shaft: [980, 596, 2044, 1696],
  crown: [4, 1728, 1020, 2044],
  belfry: [1555, 1728, 2044, 2044],
  stone: [1040, 1728, 1538, 2044],
} as const;
export type PhotoQuad = (
  p: V,
  q: V,
  r: V,
  s: V,
  patch: keyof typeof atlasPatches,
  rect?: [number, number, number, number],
) => void;
export function atlasUv(
  name: keyof typeof atlasPatches,
  u: number,
  v: number,
): XY {
  const [left, top, right, bottom] = atlasPatches[name];
  return [
    (left + (right - left) * u) / 2048,
    1 - (bottom - (bottom - top) * v) / 2048,
  ];
}
const burton = "osm/way/193357102",
  angell = "osm/way/300676078";
const bounds: Record<string, number[]> = {
  [burton]: [-83.738794774, 42.279385582, -83.738633841, 42.279506636],
  [angell]: [-83.740184158, 42.276092227, -83.73932451, 42.277438763],
};
export type CampusLandmark = "Burton Memorial Tower" | "Angell Hall";
export function identifyLandmark(f: WorldFeature): CampusLandmark | undefined {
  const id = f.properties.id;
  if (
    !id ||
    !Object.hasOwn(bounds, id) ||
    f.properties.class !== "buildings" ||
    f.properties.outline_only
  )
    return;
  const g = f.geometry,
    rings =
      g.type === "Polygon"
        ? g.coordinates
        : g.type === "MultiPolygon" && g.coordinates.length === 1
          ? g.coordinates[0]
          : [];
  if (rings.length !== 1 || (id === burton && rings[0].length !== 5)) return;
  const xs = rings[0].map((p) => p[0]),
    ys = rings[0].map((p) => p[1]);
  if (
    [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].some(
      (n, i) => Math.abs(n - bounds[id][i]) > 1.2e-5,
    )
  )
    return;
  return id === burton ? "Burton Memorial Tower" : "Angell Hall";
}

// Source dimensions from UM Regents and Bentley Historical Library. Openings,
// setback proportions, fluting and clock metalwork are architectural estimates.
export const burtonHeight = 192 * 0.3048;
const bellFloor = 120 * 0.3048;
const limestone = "#b6a98e",
  moulding = "#c6bba3",
  shade = "#827762",
  brass = "#897351";
export function burtonTower(
  ring: XY[],
  floor: number,
  paint: Paint,
  photo: PhotoQuad,
) {
  const center = ring.reduce<XY>(
    (c, a) => [c[0] + a[0] / 4, c[1] + a[1] / 4],
    [0, 0],
  );
  for (let side = 0; side < 4; side++) {
    const a = ring[side],
      b = ring[(side + 1) % 4],
      dx = b[0] - a[0],
      dz = b[1] - a[1];
    const wallLength = Math.hypot(dx, dz);
    const mx = (a[0] + b[0]) * 0.5,
      mz = (a[1] + b[1]) * 0.5;
    const scale = Math.hypot(mx - center[0], mz - center[1]);
    const nx = (mx - center[0]) / scale,
      nz = (mz - center[1]) / scale;
    function point(u: number, v: number, reveal = 0): V {
      return [
        mx + (dx / wallLength) * u + nx * reveal,
        floor + v,
        mz + (dz / wallLength) * u + nz * reveal,
      ];
    }
    function rect(
      left: number,
      right: number,
      bottom: number,
      top: number,
      offset: number,
      color: string,
    ) {
      const p = point(left, bottom, offset),
        q = point(right, bottom, offset),
        r = point(right, top, offset),
        s = point(left, top, offset);
      paint(p, q, r, color);
      paint(p, r, s, color);
    }
    const half = wallLength * 0.5;
    rect(-half, half, -1.1, bellFloor, 0, limestone);
    photo(
      point(-half, -1.1, 0.022),
      point(half, -1.1, 0.022),
      point(half, bellFloor, 0.022),
      point(-half, bellFloor, 0.022),
      "shaft",
    );
    photo(
      point(-half, bellFloor, 0.038),
      point(half, bellFloor, 0.038),
      point(half, 49.1, 0.038),
      point(-half, 49.1, 0.038),
      "belfry",
    );
    // The central three archways and two outer rectangular acoustic openings
    // pass through the tower. Their piers are extruded to show real reveals.
    const bays = 5,
      span = wallLength * 0.82,
      step = span / bays;
    for (let j = 0; j <= bays; j++) {
      const c = -span * 0.5 + j * step,
        pi = j === 0 || j === bays ? 0.48 : 0.29;
      const left = j === 0 ? -half : c - pi,
        right = j === bays ? half : c + pi;
      rect(left, right, bellFloor, 49.1, 0, j % 2 ? moulding : limestone);
      for (const u of [left, right]) {
        const p = point(u, bellFloor),
          q = point(u, 49.1),
          r = point(u, 49.1, -0.75),
          s = point(u, bellFloor, -0.75);
        paint(p, q, r, shade);
        paint(p, r, s, shade);
      }
      if (j === bays) break;
      const mid = c + step * 0.5,
        rad = step * 0.5 - 0.27,
        spring = 47.7;
      for (let k = 0; k < 8; k++) {
        const t = (k * Math.PI) / 8,
          n = ((k + 1) * Math.PI) / 8;
        const x = mid + rad * Math.cos(t),
          u = mid + rad * Math.cos(n);
        const y = spring + rad * Math.sin(t),
          v = spring + rad * Math.sin(n);
        paint(point(x, y), point(u, v), point(u, 49.45), moulding);
        paint(point(x, y), point(u, 49.45), point(x, 49.45), moulding);
      }
    }
    photo(
      point(-half, 49.1, 0),
      point(half, 49.1, 0),
      point(half, 52.3, 0),
      point(-half, 52.3, 0),
      "crown",
      [0, 0, 1, 0.34],
    );
    // Successive recessed caps meet at their corners; a horizontal ledge joins each step.
    for (const [inset, bottom, top] of [
      [0.34, 52.3, 55.1],
      [0.71, 55.1, 57.8],
      [0.95, 57.8, burtonHeight],
    ]) {
      const prev = inset === 0.34 ? 0 : inset === 0.71 ? 0.34 : 0.71;
      const u = half - inset,
        l = half - prev;
      photo(
        point(-u, bottom, -inset),
        point(u, bottom, -inset),
        point(u, top, -inset),
        point(-u, top, -inset),
        "crown",
        [
          0,
          (bottom - 49.1) / (burtonHeight - 49.1),
          1,
          (top - 49.1) / (burtonHeight - 49.1),
        ],
      );
      const p = point(-l, bottom, -prev),
        q = point(l, bottom, -prev),
        r = point(u, bottom, -inset),
        s = point(-u, bottom, -inset);
      paint(p, q, r, moulding);
      paint(p, r, s, moulding);
    }
    const top = burtonHeight,
      r = half - 0.95;
    paint(
      point(-r, top, -0.95),
      point(r, top, -0.95),
      [center[0], floor + top, center[1]],
      moulding,
    );
    // The photographed aperture mask includes the clock dial and hands.
    // A bell visible through opposing bays has a flared skirt and crown.
    if (side === 0)
      for (let j = 0; j < 16; j++) {
        const a = (j * Math.PI) / 8,
          b = ((j + 1) * Math.PI) / 8;
        const v = (a: number, r: number, h: number): V => [
          center[0] + Math.cos(a) * r,
          floor + h,
          center[1] + Math.sin(a) * r,
        ];
        for (const [lo, lr, hi, hr] of [
          [38.4, 1.45, 39.2, 1.0],
          [39.2, 1.0, 40.7, 0.67],
          [40.7, 0.67, 41, 0.26],
        ]) {
          paint(v(a, lr, lo), v(b, lr, lo), v(b, hr, hi), brass);
          paint(v(a, lr, lo), v(b, hr, hi), v(a, hr, hi), brass);
        }
      }
  }
}

export function isAngellPortico(a: XY, b: XY, outer: XY[]) {
  const minX = Math.min(...outer.map((p) => p[0]));
  return (
    Math.max(a[0], b[0]) < minX + 1.7 &&
    Math.abs(a[1] - b[1]) > 38 &&
    Math.abs(a[1] - b[1]) < 45
  );
}

/** Fill the State Street recess with eight free-standing faceted Doric shafts.
 * Only the west projecting frontage of the registered outline qualifies. */
export function angellPortico(
  a: XY,
  b: XY,
  bottom: number,
  eaves: number,
  paint: Paint,
  photo: PhotoQuad,
) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    width = Math.hypot(dx, dz);
  const ux = dx / width,
    uz = dz / width,
    nx = -Math.abs(uz),
    nz = Math.sign(uz) * ux;
  const height = Math.min(12.8, (eaves - bottom) * 0.63),
    plinth = bottom + 0.8,
    top = plinth + height;
  const point = (s: number, y: number, depth: number): V => [
    a[0] + ux * s + nx * depth,
    y,
    a[1] + uz * s + nz * depth,
  ];
  function quad(p: V, q: V, r: V, s: V, c: string) {
    paint(p, q, r, c);
    paint(p, r, s, c);
  }
  // The recessed wall is separate from the shafts so a moving observer sees
  // parallax and different windows through each interval.
  const wings = 0.06 * width,
    interval = (width - 2 * wings) / 7;
  for (let i = -1; i <= 7; i++) {
    const left = Math.max(0, wings + i * interval),
      right = Math.min(width, wings + (i + 1) * interval);
    photo(
      point(left, bottom - 0.5, -3),
      point(right, bottom - 0.5, -3),
      point(right, top, -3),
      point(left, top, -3),
      i % 2 ? "bayA" : "bayB",
    );
  }
  for (const s of [0, width])
    quad(
      point(s, bottom - 0.5, -3),
      point(s, bottom - 0.5, 0),
      point(s, top, 0),
      point(s, top, -3),
      limestone,
    );
  quad(
    point(0, top, -3),
    point(width, top, -3),
    point(width, top, 0),
    point(0, top, 0),
    shade,
  );
  for (let i = 0; i < 8; i++) {
    const s = width * (0.065 + (0.87 * i) / 7);
    for (let j = 0; j < 32; j++) {
      const t = (j * Math.PI) / 16,
        n = ((j + 1) * Math.PI) / 16;
      const p = (theta: number, r: number, y: number) =>
        point(s + Math.cos(theta) * r, y, -0.9 + Math.sin(theta) * r);
      for (const [yb, rb, yt, rt] of [
        [plinth, 0.86, plinth + 0.24, 0.86],
        [plinth + 0.24, 0.78, top - 0.65, 0.64],
        [top - 0.65, 0.64, top - 0.31, 0.89],
        [top - 0.31, 0.89, top, 0.89],
      ]) {
        const k = j % 2 === 0 ? 1 : 0.96,
          l = j % 2 === 0 ? 0.96 : 1;
        quad(
          p(t, rb * k, yb),
          p(n, rb * l, yb),
          p(n, rt * l, yt),
          p(t, rt * k, yt),
          j % 2 ? moulding : limestone,
        );
      }
    }
  }
  for (let j = 0; j < 5; j++) {
    const near = 0.15 + j * 0.34,
      far = near + 0.34,
      y = plinth - j * 0.16;
    quad(
      point(0, y, near),
      point(width, y, near),
      point(width, y, far),
      point(0, y, far),
      moulding,
    );
    quad(
      point(0, y, far),
      point(width, y, far),
      point(width, y - 0.16, far),
      point(0, y - 0.16, far),
      limestone,
    );
  }
  quad(
    point(0, plinth, -3),
    point(width, plinth, -3),
    point(width, plinth, 0.15),
    point(0, plinth, 0.15),
    moulding,
  );
  return { top, crown: eaves };
}
