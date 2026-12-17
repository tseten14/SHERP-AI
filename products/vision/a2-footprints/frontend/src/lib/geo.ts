/**
 * Small geographic helpers shared by the sidebar tools and the map.
 *
 * What: Meters ↔ degrees conversion for the scan square, in the flat-earth
 * approximation that is accurate enough at Ann Arbor's scale.
 *
 * Why: `circleBbox` (App.tsx) and `squareBounds` (FootprintMap.tsx) each carried
 * their own copy of the 111320 m/degree constant and the cos(lat) correction.
 * Two copies of the same projection math is how a scan square and its preview
 * silently drift apart.
 *
 * Non-technical: converts "200 meters" into "how much latitude/longitude is
 * that here", so the square you draw matches the area actually scanned.
 */

/** Meters per degree of latitude (spherical approximation). */
export const METERS_PER_DEGREE_LAT = 111320;

/**
 * Degree deltas for a given distance in meters at a latitude.
 *
 * Longitude degrees shrink by cos(latitude), so a square drawn in degrees stays
 * square on the ground.
 */
export function metersToDegrees(
  lat: number,
  meters: number
): { dLat: number; dLng: number } {
  return {
    dLat: meters / METERS_PER_DEGREE_LAT,
    dLng: meters / (METERS_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180)),
  };
}

/**
 * Convert a square scan area into the bounding box the backend expects.
 *
 * @param center - Center as [latitude, longitude] in degrees.
 * @param radiusM - Half-width of the square in meters (center to edge).
 * @returns `[west, south, east, north]` for GeoJSON/API use.
 */
export function circleBbox(
  center: [number, number],
  radiusM: number
): [number, number, number, number] {
  const [lat, lng] = center;
  const { dLat, dLng } = metersToDegrees(lat, radiusM);
  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}
