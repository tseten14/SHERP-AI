import { distanceMeters } from "../geo";
import type { POIMarker, RoadSegment, TrafficResponse, RouteData } from "./traffic";

type Point = [number, number];
interface CityFeature {
  properties: {
    source_id: string;
    subclass: string;
    name?: string;
    drive?: boolean;
    tags?: string;
    oneway?: string;
  };
  geometry: { type: "Point"; coordinates: Point } | { type: "LineString"; coordinates: Point[] };
}

function envelope(lat: number, lon: number, miles: number) {
  const dy = (miles * 1609.34) / 111195;
  const dx = dy / Math.cos((lat * Math.PI) / 180);
  return [lon - dx, lat - dy, lon + dx, lat + dy];
}

export function inCity(lat: number, lon: number, miles: number, bounds = [-83.835, 42.205, -83.645, 42.345]) {
  const [w, s, e, n] = envelope(lat, lon, miles);
  return w >= bounds[0] && s >= bounds[1] && e <= bounds[2] && n <= bounds[3];
}

// Project this small search disk to a local tangent plane and intersect each
// segment with the circle. A way can cross the disk with both endpoints outside.
function fractionInside(a: Point, b: Point, center: Point, radius: number) {
  const scale = 111195 * Math.cos((center[0] * Math.PI) / 180);
  const x = (a[1] - center[1]) * scale,
    y = (a[0] - center[0]) * 111195;
  const dx = (b[1] - a[1]) * scale,
    dy = (b[0] - a[0]) * 111195;
  const squared = dx * dx + dy * dy;
  if (!squared) return 0;
  const t = -(x * dx + y * dy) / squared;
  const half = Math.sqrt(Math.max(0, radius ** 2 - (x + t * dx) ** 2 - (y + t * dy) ** 2) / squared);
  return Math.max(0, Math.min(1, t + half) - Math.max(0, t - half));
}

export function analyzeCityFeatures(
  features: CityFeature[],
  center: Point,
  miles: number,
  date: string,
): TrafficResponse {
  const [lat, lon] = center;
  const radius = miles * 1609.34;
  const roads: RoadSegment[] = [];
  const markers: POIMarker[] = [];
  const byType: Record<string, number> = {};
  const speedLimits: Record<string, number> = {};
  let length = 0;
  for (const { properties: p, geometry } of features) {
    const id = Number(p.source_id?.split("/")[1]);
    if (!Number.isSafeInteger(id)) continue;
    if (geometry.type === "Point" && p.subclass === "traffic_signals") {
      const [lng, y] = geometry.coordinates;
      if (distanceMeters(lat, lon, y, lng) <= radius) markers.push({ id, lat: y, lon: lng, type: "signal" });
    }
    if (geometry.type !== "LineString" || !p.drive) continue;
    const coordinates = geometry.coordinates.map(([lng, y]): Point => [y, lng]);
    // Inspect the full OSM way, but count only its in-radius length toward road density.
    let whole = 0,
      inside = 0;
    for (let i = 1; i < coordinates.length; i++) {
      const a = coordinates[i - 1],
        b = coordinates[i];
      const distance = distanceMeters(...a, ...b);
      whole += distance;
      inside += distance * fractionInside(a, b, center, radius);
    }
    if (!(inside > 0)) continue;
    length += inside;
    const tags = JSON.parse(p.tags || "{}");
    const speedLimit = tags.maxspeed || null;
    if (speedLimit) speedLimits[speedLimit] = (speedLimits[speedLimit] ?? 0) + 1;
    byType[p.subclass] = (byType[p.subclass] ?? 0) + 1;
    roads.push({
      id,
      coordinates,
      name: p.name || null,
      highway: p.subclass,
      oneway: p.oneway || tags.oneway || null,
      lengthMeters: Math.round(whole),
      speedLimit,
    });
  }
  return {
    success: true,
    metadata: {
      citySnapshot: date,
      center: { lat, lon },
      destination: null,
      radiusMiles: miles,
      isRouteMode: false,
      timestamp: new Date().toISOString(),
      routeDurationEstimateStr: null,
      roadWaysMatched: roads.length,
      elementsProcessed: roads.length + markers.length,
    },
    data: {
      roads: {
        total: new Set(roads.map((r) => r.name).filter(Boolean)).size,
        byType,
        totalLength: length / 1000,
      },
      trafficSignals: markers.length,
      speedLimits,
      oneWayRoads: roads.filter((r) => ["yes", "-1", "1", "true"].includes(r.oneway ?? "")).length,
      roadDensity: (length * 1000) / (Math.PI * radius ** 2),
      intersections: null,
      busStops: null,
      parkingAreas: null,
      railwayStations: null,
      bridgesAndTunnels: null,
      connectivityScore: null,
      congestionScore: null,
      congestionLevel: null,
    },
    visualData: { routes: null, roadSegments: roads, poiMarkers: markers },
  };
}

export async function analyzeCity(lat: number, lon: number, miles: number, signal: AbortSignal) {
  const [catalog, response] = await Promise.all([
    fetch("/api/map/city", { signal }),
    fetch("/api/map/city?bbox=" + envelope(lat, lon, miles).join(","), { signal }),
  ]);
  if (catalog.ok && response.ok) {
    const [manifest, data] = await Promise.all([catalog.json(), response.json()]);
    const date = manifest.osm_timestamp || manifest.built_on;
    if (
      date &&
      Array.isArray(manifest.bounds) &&
      inCity(lat, lon, miles, manifest.bounds) &&
      !data.truncated &&
      Array.isArray(data.features)
    ) {
      return analyzeCityFeatures(data.features, [lat, lon], miles, String(date).slice(0, 10));
    }
  }
  throw new Error("Local streets unavailable. Choose the public network to retry.");
}

interface Journey {
  points: Point[];
  km: number;
  seconds: number;
}

export function signalsAlong(coordinates: Point[], features: CityFeature[]) {
  const markers: POIMarker[] = [];
  for (const { properties: p, geometry } of features) {
    if (geometry.type !== "Point" || p.subclass !== "traffic_signals") continue;
    const [lon, lat] = geometry.coordinates;
    if (coordinates.some((end, i) => i > 0 && fractionInside(coordinates[i - 1], end, [lat, lon], 25) > 0)) {
      markers.push({ id: Number(p.source_id.split("/")[1]), type: "signal", lat, lon });
    }
  }
  return markers;
}

// Keep route estimates usable if the city inventory is incomplete for this trip.
export async function cityJourneys(from: Point, to: Point, signal: AbortSignal): Promise<RouteData[]> {
  const q = new URLSearchParams({ from: [from[1], from[0]].join(","), to: [to[1], to[0]].join(",") });
  const response = await fetch("/api/map/route?" + q, { signal });
  const data = await response.json();
  if (!response.ok || !data.routes?.length)
    throw new Error("No city route returned. Check both endpoints or try the public network.");
  const routes: RouteData[] = data.routes.map((r: Journey) => ({
    engine: "Valhalla",
    durationSeconds: r.seconds,
    distanceMeters: r.km * 1000,
    coordinates: r.points.map(([lng, lat]) => [lat, lng]),
  }));
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const route of routes)
    for (const [lat, lng] of route.coordinates) {
      const [w, s, e, n] = envelope(lat, lng, 26 / 1609.34);
      bbox[0] = Math.min(w, bbox[0]);
      bbox[1] = Math.min(s, bbox[1]);
      bbox[2] = Math.max(e, bbox[2]);
      bbox[3] = Math.max(n, bbox[3]);
    }
  try {
    const [manifest, source] = await Promise.all([
      fetch("/api/map/city", { signal }),
      fetch("/api/map/city?bbox=" + bbox.join(","), { signal }),
    ]);
    if (!manifest.ok || !source.ok) return routes;
    const [{ bounds, osm_timestamp }, { features, truncated }] = await Promise.all([
      manifest.json(),
      source.json(),
    ]);
    if (
      truncated ||
      !bounds ||
      !features ||
      bbox[0] < bounds[0] ||
      bbox[1] < bounds[1] ||
      bbox[2] > bounds[2] ||
      bbox[3] > bounds[3]
    )
      return routes;
    return routes.map((r) => ({
      ...r,
      nearbySignals: signalsAlong(r.coordinates, features),
      citySnapshot: osm_timestamp?.slice(0, 10),
    }));
  } catch (error) {
    if (signal.aborted) throw error;
    return routes;
  }
}
