/**
 * Circle–polygon hit tests for Alt+drag merge selection (no turf dependency).
 *
 * What: Geometric helpers that decide which building polygons intersect a
 * circle the reviewer dragged on the map (merge / erase lasso).
 *
 * Why: Keeps selection math in a small pure module so FootprintMap stays
 * focused on rendering.
 *
 * Fits: Used by FootprintMap to select roofs touched by a circle.
 *
 * In plain English: Works out which buildings fall inside a circle the reviewer drew on the map.
 */

import type { Feature, Geometry, Position } from "geojson";

const METERS_PER_DEGREE = (Math.PI * 6_371_000) / 180;

function pointInRing(lng: number, lat: number, ring: Position[]): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Distance from the origin to the closest point of a segment in local meters. */
function segmentDistance(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Check the filled parts and the closest point on every roof edge. */
export function polygonIntersectsCircle(
  geom: Geometry,
  centerLat: number,
  centerLng: number,
  radiusM: number
): boolean {
  if (radiusM <= 0) return false;
  const polygons = geom.type === "Polygon" ? [geom.coordinates]
    : geom.type === "MultiPolygon" ? geom.coordinates : [];
  const lngScale = METERS_PER_DEGREE * Math.cos((centerLat * Math.PI) / 180);

  for (const [outer, ...holes] of polygons) {
    if (!outer?.length) continue;
    if (pointInRing(centerLng, centerLat, outer) && !holes.some((ring) => pointInRing(centerLng, centerLat, ring))) {
      return true;
    }
    for (const ring of [outer, ...holes]) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [lngA, latA] = ring[j];
        const [lngB, latB] = ring[i];
        if (segmentDistance(
          (lngA - centerLng) * lngScale, (latA - centerLat) * METERS_PER_DEGREE,
          (lngB - centerLng) * lngScale, (latB - centerLat) * METERS_PER_DEGREE,
        ) <= radiusM) return true;
      }
    }
  }
  return false;
}

/** Collect detection ids whose geometries intersect the lasso circle. */
export function idsIntersectingCircle(
  features: Feature[],
  centerLat: number,
  centerLng: number,
  radiusM: number
): number[] {
  const ids: number[] = [];
  for (const f of features) {
    if (!f.geometry) continue;
    const id = Number((f.properties as { id?: unknown } | null)?.id);
    if (!id) continue;
    if (polygonIntersectsCircle(f.geometry, centerLat, centerLng, radiusM)) {
      ids.push(id);
    }
  }
  return [...new Set(ids)].sort((a, b) => a - b);
}
