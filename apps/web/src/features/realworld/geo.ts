import type { Feature } from "geojson";

export type Coord = [number, number];
export type XY = [number, number];
export type Bounds = [west: number, south: number, east: number, north: number];
export type Tile = [z: number, x: number, y: number];
export type Mode = "Overview" | "Drone" | "Walk" | "Drive" | "Navigate";
export const radii = [100, 250, 500, 1000, 2000] as const;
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

/** Tangent metric frame, adapted from OpenGeoWorld data.js (MIT). X east, Z south. */
export function frame([lon, lat]: Coord) {
  const phi = lat * rads;
  const w = Math.sqrt(1 - 0.00669437999 * Math.sin(phi) ** 2);
  const east = (6378137 / w) * Math.cos(phi) * rads;
  const north = (6335439.327 / w ** 3) * rads;
  return {
    toLocal: (at: Coord): XY => [
      wrap(at[0] - lon) * east,
      (lat - at[1]) * north,
    ],
    toGeo: (x: number, z: number): Coord => [
      wrap(lon + x / east),
      lat - z / north,
    ],
    bounds(size: number): Bounds {
      return [
        lon - size / east,
        lat - size / north,
        lon + size / east,
        lat + size / north,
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

export function annArbor([west, south, east, north]: Bounds) {
  return west >= -83.96 && east <= -83.49 && south >= 42.09 && north <= 42.46;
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
