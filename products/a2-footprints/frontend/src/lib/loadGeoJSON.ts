/**
 * Static GeoJSON loader for the Ann Arbor review map.
 *
 * What: Fetches GeoJSON files baked into `public/data/` (Microsoft footprints,
 * reference strata, candidate fallback) and returns them as typed FeatureCollections.
 *
 * Why: Reference layers ship with the frontend so the map works even before the
 * review API is running; missing files should not crash the UI.
 *
 * Fits: Used by FootprintMap (reference + strata) and reviewApi (offline candidate
 * fallback). Complements the live `/api/*` clients in detectionsApi and reviewApi.
 *
 * Interacts: HTTP `fetch` only — no backend dependency when files exist locally.
 *
 * Non-technical: Think of this as opening a pre-made map overlay from disk
 * instead of asking the server for it.
 */

import type { FeatureCollection, Geometry, GeoJsonProperties } from "geojson";

/** Empty collection returned when a layer URL is missing or unreachable. */
const EMPTY: FeatureCollection<Geometry, GeoJsonProperties> = {
  type: "FeatureCollection",
  features: [],
};

/**
 * Fetch a GeoJSON layer from a URL (typically under `/data/`).
 *
 * @param url - Absolute or root-relative path to a `.geojson` file.
 * @returns Parsed FeatureCollection, or `EMPTY` if the request fails or is not OK.
 * @sideEffects Network fetch only; never throws.
 */
export async function loadGeoJSON(
  url: string
): Promise<FeatureCollection<Geometry, GeoJsonProperties>> {
  try {
    const res = await fetch(url);
    if (!res.ok) return EMPTY;
    return (await res.json()) as FeatureCollection<Geometry, GeoJsonProperties>;
  } catch {
    return EMPTY;
  }
}
