import type { Geometry, Position } from "geojson";
import { mercatorLimit, wrap, type WorldFeature } from "./geo";

const coord = (p: Position) =>
  Array.isArray(p) &&
  p.length >= 2 &&
  Number.isFinite(p[0]) &&
  Number.isFinite(p[1]) &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= mercatorLimit;
const line = (points: Position[]) =>
  Array.isArray(points) &&
  points.length >= 2 &&
  points.every(coord) &&
  points.some((p) => p[0] !== points[0][0] || p[1] !== points[0][1]);
function ring(points: Position[]) {
  if (!line(points) || points.length < 4) return false;
  const [lon, lat] = points[0],
    end = points[points.length - 1];
  if (lon !== end[0] || lat !== end[1]) return false;
  // Translate before computing signed area to retain precision for small footprints.
  let area = 0,
    lastX = 0,
    lastY = 0;
  for (let i = 1; i < points.length; i++) {
    const d = points[i][0] - lon,
      x = Math.abs(d) > 180 ? wrap(d) : d,
      y = points[i][1] - lat;
    area += lastX * y - x * lastY;
    lastX = x;
    lastY = y;
  }
  return area !== 0;
}
const polygon = (rings: Position[][]) =>
  Array.isArray(rings) && rings.length > 0 && rings.every(ring);
function valid(g: Geometry) {
  switch (g.type) {
    case "Point":
      return coord(g.coordinates);
    case "LineString":
      return line(g.coordinates);
    case "MultiLineString":
      return (
        Array.isArray(g.coordinates) &&
        g.coordinates.length > 0 &&
        g.coordinates.every(line)
      );
    case "Polygon":
      return polygon(g.coordinates);
    case "MultiPolygon":
      return (
        Array.isArray(g.coordinates) &&
        g.coordinates.length > 0 &&
        g.coordinates.every(polygon)
      );
    default:
      return false;
  }
}

function mapTags(value: unknown): Record<string, string> {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const tags: Record<string, string> = {};
  for (const [key, v] of Object.entries(value))
    if (
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean"
    )
      tags[key] = String(v);
  return tags;
}
const truth = (value: unknown) =>
  value === true ||
  value === 1 ||
  value === "1" ||
  value === "true" ||
  value === "yes";
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
export type InventoryQuality = { rejected: number; duplicates: number };

/** Retain provider identities. Nearby features from different publishers can
 * be distinct fixtures. Only exact source-record identity can drop a repeat. */
export function normalizeInventory(
  rows: WorldFeature[],
  quality?: InventoryQuality,
) {
  const unique = new Map<string, WorldFeature>();
  for (const row of rows) {
    const p = row?.properties;
    const id = text(p?.id),
      source = text(p?.source),
      group = text(p?.class);
    if (
      row?.type !== "Feature" ||
      !id ||
      !source ||
      !group ||
      !row.geometry ||
      !valid(row.geometry)
    ) {
      if (quality) quality.rejected++;
      continue;
    }
    const key = JSON.stringify([source, id]);
    if (unique.has(key)) {
      if (quality) quality.duplicates++;
      continue;
    }
    const props = {
      ...p,
      id,
      source,
      class: group,
      subclass: text(p.subclass),
      name: text(p.name),
      drive: truth(p.drive),
      outline_only: truth(p.outline_only),
      tags: mapTags(p.tags),
    };
    unique.set(key, { ...row, properties: props });
  }
  return [...unique.values()];
}
