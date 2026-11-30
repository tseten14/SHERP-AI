import type { Geometry, Position } from "geojson";

const rad = Math.PI / 180;
const radius = 6371008.8;

function ringMetrics(ring: Position[]) {
  if (ring.length < 4 || ring.some(([lon, lat]) =>
    !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)) return null;
  const first = ring[0], last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) return null;
  let surface = 0, length = 0;
  const reference = Math.sin(first[1] * rad);
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    const lat1 = a[1] * rad, lat2 = b[1] * rad;
    const delta = ((b[0] - a[0] + 540) % 360 - 180) * rad;
    // Subtract a common latitude term to retain precision on small footprints.
    surface += delta * (Math.sin(lat1) + Math.sin(lat2) - 2 * reference);
    const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(delta / 2) ** 2;
    length += 2 * radius * Math.asin(Math.sqrt(Math.min(1, h)));
  }
  return { area: Math.abs(surface) * radius ** 2 / 2, length };
}

/** Spherical plan area and total boundary length, including interior courtyards. */
export function footprintMetrics(geometry: Geometry) {
  const parts = geometry.type === "Polygon" ? [geometry.coordinates] :
    geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  if (!parts.length) return null;
  let area = 0, perimeter = 0, holes = 0;
  for (const rings of parts) {
    let partArea = 0;
    if (!rings.length) return null;
    for (let i = 0; i < rings.length; i++) {
      const metrics = ringMetrics(rings[i]);
      if (!metrics || !metrics.area) return null;
      partArea += i === 0 ? metrics.area : -metrics.area;
      perimeter += metrics.length;
    }
    if (partArea <= 0) return null;
    area += partArea;
    holes += rings.length - 1;
  }
  return { area, perimeter, parts: parts.length, holes };
}
