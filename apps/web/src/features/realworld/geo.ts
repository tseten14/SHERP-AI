import type { Feature } from "geojson";

export type Coord = [number, number];
export type XY = [number, number];
export type Bounds = [west: number, south: number, east: number, north: number];
export type Tile = [z: number, x: number, y: number];
export type Mode = "Overview" | "Drone" | "Walk" | "Drive" | "Navigate";
export const radii = [100, 250, 500, 1000, 2000, 5000] as const;
export type Radius = (typeof radii)[number];
export const campus: Coord = [-83.73825, 42.27695];
export const mercatorLimit = 85.05112878;

export type Properties = {
  id?: string;
  source?: string;
  class?: string;
  subclass?: string;
  name?: string;
  tags?: Record<string, string> | string;
  height_m?: number;
  base_m?: number;
  height_basis?: string;
  landmark?: "Burton Memorial Tower" | "Angell Hall";
  roofSample?: { hex: string; pixels: number };
  heightSampleCells?: number;
  lanes?: number;
  drive?: boolean;
  outline_only?: boolean;
  seamBounds?: Bounds;
};
export type WorldFeature = Feature<GeoJSON.Geometry, Properties>;

const rads = Math.PI / 180;
export const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
export const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/** WGS84 ellipsoid surface projected onto the local east/north tangent plane.
 * X points east, Z south. The inverse intersects the local vertical with the ellipsoid.
 * Intercontinental coordinates only serve clipping and retain a monotonic coarse projection. */
export function frame([lon, lat]: Coord) {
  const a = 6378137,
    e2 = 6.6943799901413165e-3,
    b2 = a * a * (1 - e2);
  const phi = lat * rads,
    sin = Math.sin(phi),
    cos = Math.cos(phi);
  const N = a / Math.sqrt(1 - e2 * sin * sin),
    baseX = N * cos,
    baseZ = N * (1 - e2) * sin;
  const east = N * cos * rads,
    north = ((N * (1 - e2)) / (1 - e2 * sin * sin)) * rads;
  const verticalCoefficient = (cos * cos) / (a * a) + (sin * sin) / b2;
  function toLocal(at: Coord): XY {
    const dlon = wrap(at[0] - lon);
    if (Math.abs(dlon) > 15 || Math.abs(at[1] - lat) > 15)
      return [dlon * east, (lat - at[1]) * north];
    const target = at[1] * rads,
      s = Math.sin(target),
      c = Math.cos(target),
      n = a / Math.sqrt(1 - e2 * s * s);
    const delta = dlon * rads;
    return [
      n * c * Math.sin(delta),
      sin * (n * c * Math.cos(delta) - baseX) -
        cos * (n * (1 - e2) * s - baseZ),
    ];
  }
  function toGeo(x: number, z: number): Coord {
    if (Math.abs(x) > east * 15 || Math.abs(z) > north * 15)
      return [wrap(lon + x / east), lat - z / north];
    const px = baseX + z * sin,
      pz = baseZ - z * cos;
    const linear = (px * cos) / (a * a) + (pz * sin) / b2;
    const residual = (px * px + x * x) / (a * a) + (pz * pz) / b2 - 1;
    const up =
      -residual /
      (linear +
        Math.sqrt(
          Math.max(0, linear * linear - verticalCoefficient * residual),
        ));
    const hx = px + up * cos,
      hz = pz + up * sin;
    return [
      wrap(lon + Math.atan2(x, hx) / rads),
      Math.atan2(hz, Math.hypot(hx, x) * (1 - e2)) / rads,
    ];
  }
  return {
    toLocal,
    toGeo,
    bounds(size: number): Bounds {
      const corners = [
        toGeo(-size, -size),
        toGeo(size, -size),
        toGeo(size, size),
        toGeo(-size, size),
        toGeo(0, -size),
        toGeo(0, size),
      ];
      const meridians = corners.map((p) => lon + wrap(p[0] - lon));
      const parallels = corners.map((p) => p[1]);
      return [
        Math.min(...meridians),
        Math.min(...parallels),
        Math.max(...meridians),
        Math.max(...parallels),
      ];
    },
  };
}

export function validCoord(value: unknown): value is Coord {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(Number.isFinite) &&
    Math.abs(value[0]) <= 180 &&
    Math.abs(value[1]) <= mercatorLimit
  );
}

export const annArborBounds: Bounds = [-83.96, 42.09, -83.49, 42.46];

export function annArbor([west, south, east, north]: Bounds) {
  const [w, s, e, n] = annArborBounds;
  return west >= w && east <= e && south >= s && north <= n;
}

export function tilePixel(lon: number, lat: number, z: number): XY {
  const sin = Math.sin(clamp(lat, -mercatorLimit, mercatorLimit) * rads);
  const n = 2 ** z;
  return [
    ((lon + 180) / 360) * n,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * n,
  ];
}

export function tilesFor(
  [west, south, east, north]: Bounds,
  z: number,
): Tile[] {
  const [left, top] = tilePixel(west, north, z);
  const [right, bottom] = tilePixel(east, south, z);
  const list: Tile[] = [];
  const n = 2 ** z;
  for (
    let y = Math.max(0, Math.floor(top));
    y <= Math.min(n - 1, Math.floor(bottom));
    y++
  ) {
    for (let x = Math.floor(left); x <= Math.floor(right); x++)
      list.push([z, (x + n) % n, y]);
  }
  return list;
}

export function tileBounds([z, x, y]: Tile): Bounds {
  const n = 2 ** z;
  const lat = (ty: number) =>
    Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) / rads;
  return [(x / n) * 360 - 180, lat(y + 1), ((x + 1) / n) * 360 - 180, lat(y)];
}

export function tagsOf(feature: WorldFeature): Record<string, string> {
  const tags = feature.properties.tags;
  if (typeof tags !== "string") return tags ?? {};
  try {
    return JSON.parse(tags) ?? {};
  } catch {
    return {};
  }
}
