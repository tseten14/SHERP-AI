export interface TrafficAnalysis {
  roads: {
    total: number;
    byType: Record<string, number>;
    totalLength: number;
  };
  intersections: number | null;
  trafficSignals: number;
  speedLimits: Record<string, number>;
  oneWayRoads: number;
  parkingAreas: number | null;
  busStops: number | null;
  railwayStations: number | null;
  bridgesAndTunnels: number | null;
  roadDensity: number;
  connectivityScore: number | null;
  congestionScore: number | null;
  congestionLevel: string | null;
}

export interface AnalysisMetadata {
  citySnapshot?: string;
  isRouteMode: boolean;
  center: { lat: number; lon: number };
  destination: { lat: number; lon: number } | null;
  radiusMiles: number | null;
  roadWaysMatched?: number;
  waysWithGeometry?: number;
  elementsProcessed: number;
  timestamp: string;
  routeDurationEstimateStr: string | null;
  /** True when OSRM path is returned but OSM corridor scan was skipped (e.g. very long routes). */
  routeAnalysisSkipped?: boolean;
  routeAnalysisSkipReason?: string | null;
  /** True when the full road-network Overpass scan was skipped; signals may still be sampled along the corridor. */
  routeCorridorLimitedScan?: boolean;
  routeCorridorLimitedScanNote?: string | null;
  /** Some long-route Overpass segments failed; route geometry should still be present. */
  routeSignalScanDegraded?: boolean;
  routeSignalScanNote?: string | null;
  /** Full route-corridor Overpass union failed; smaller signal-only requests succeeded. */
  routeUnionFallbackApplied?: boolean;
  routeUnionFallbackNote?: string | null;
}

export interface POIMarker {
  type: "signal" | "bus_stop" | "station";
  lat: number;
  lon: number;
  id: number;
}

export interface RouteData {
  engine?: "Valhalla" | "OSRM";
  nearbySignals?: POIMarker[];
  citySnapshot?: string;
  coordinates: [number, number][];
  durationSeconds: number;
  distanceMeters: number;
}

export interface RoadSegment {
  id: number;
  name: string | null;
  highway: string;
  speedLimit: string | null;
  oneway: string | null;
  lengthMeters: number;
  coordinates: [number, number][];
}

export interface TrafficVisualData {
  roadSegments?: RoadSegment[];
  routes: RouteData[] | null;
  poiMarkers: POIMarker[];
}

export interface TrafficResponse {
  success: boolean;
  error?: string;
  data?: TrafficAnalysis;
  metadata?: AnalysisMetadata;
  visualData?: TrafficVisualData;
}

export async function analyzeTraffic(
  lat: number,
  lon: number,
  destLat?: number | string,
  destLon?: number | string,
  radiusMiles: number = 0.1,
  signal?: AbortSignal,
): Promise<TrafficResponse> {
  try {
    const payload: Record<string, number> = { lat, lon };
    const hasDest =
      destLat != null &&
      destLon != null &&
      destLat !== "" &&
      destLon !== "" &&
      Number.isFinite(Number(destLat)) &&
      Number.isFinite(Number(destLon));
    if (hasDest) {
      payload.destLat = Number(destLat);
      payload.destLon = Number(destLon);
    } else {
      payload.radiusMiles = radiusMiles;
    }

    // Long driving routes hit many Overpass mirrors; 2min is too short (browser + Vite proxy were cutting off first).
    const clientTimeoutMs = 600000; // 10 minutes
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    else signal?.addEventListener("abort", cancel, { once: true });
    const timeoutId = setTimeout(cancel, clientTimeoutMs);
    try {
      const response = await fetch(
        new URL("../api/traffic-analysis", window.location.origin + import.meta.env.BASE_URL),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        },
      );

      const data = await response.json();

      if (!response.ok) {
        return { success: false, error: data.error || `Server error: ${response.status}` };
      }

      if (data.success === false && data.error) {
        return { success: false, error: data.error };
      }

      return data;
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", cancel);
    }
  } catch (error) {
    if (signal?.aborted) return { success: false, error: "Analysis cancelled" };
    const msg =
      error instanceof Error && error.name === "AbortError"
        ? "Request timed out after several minutes. Try again, use Area radius for a small region, or set OVERPASS_URL to a dedicated Overpass instance."
        : error instanceof Error
          ? error.message
          : "Network error communicating with the server";
    return { success: false, error: msg };
  }
}
