import { booleanPointInPolygon, bbox } from "@turf/turf";
import RBush from "rbush";
import { angleDelta, direction } from "./drive-model";
import { distance, type Coord } from "./routes";
import type { SensorObject } from "./city-objects";

export type Detection = SensorObject & {
  distance: number;
  bearing: number;
  side: "left" | "ahead" | "right";
  eta: number | null;
};
export type DetectionEvent = Detection & { t: number };
type Indexed = SensorObject & {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};
export function sensorIndex(objects: SensorObject[]) {
  return new RBush<Indexed>().load(
    objects.map((o) => {
      const [minX, minY, maxX, maxY] = o.geometry ? bbox(o.geometry) : [...o.at, ...o.at];
      return { ...o, minX, minY, maxX, maxY };
    }),
  );
}
function nearestMappedPoint(o: SensorObject, at: Coord): Coord {
  const g = o.geometry;
  if (!g) return o.at;
  if ((g.type === "Polygon" || g.type === "MultiPolygon") && booleanPointInPolygon(at, g)) return at;
  const rings = g.type === "LineString" ? [g.coordinates] :
    g.type === "MultiPolygon" ? g.coordinates.flat() : g.coordinates;
  const scale = Math.cos(at[1] * Math.PI / 180);
  let best = Infinity, result = o.at;
  for (const line of rings) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i-1], b = line[i];
      const dx = (b[0]-a[0])*scale, dy = b[1]-a[1];
      const t = Math.max(0, Math.min(1, (((at[0]-a[0])*scale)*dx+(at[1]-a[1])*dy)/(dx*dx+dy*dy || 1)));
      const x = a[0]+t*(b[0]-a[0]), y = a[1]+t*dy;
      const gap = ((at[0]-x)*scale)**2+(at[1]-y)**2;
      if (gap < best) { best = gap; result = [x,y]; }
    }
  }
  return result;
}

export const GAME_RADIUS = 20;
export type ScanShape = "navigation" | "circle";
export function sense(
  index: ReturnType<typeof sensorIndex>,
  at: Coord,
  heading: number,
  speed: number,
  shape: ScanShape = "navigation",
): Detection[] {
  const dy = ((shape === "circle" ? GAME_RADIUS : 60) + 0.2) / 111195,
    dx = dy / Math.cos((at[1] * Math.PI) / 180);
  const seen = new Set<string>();
  return index
    .search({
      minX: at[0] - dx,
      maxX: at[0] + dx,
      minY: at[1] - dy,
      maxY: at[1] + dy,
    })
    .flatMap(({ minX, maxX, minY, maxY, ...o }) => {
      void minX;
      void maxX;
      void minY;
      void maxY;
      const location = nearestMappedPoint(o, at);
      const gap = distance(at, location),
        bearing = gap < 0.01 ? 0 : angleDelta(heading, direction(at, location));
      if (
        shape === "circle"
          ? gap > GAME_RADIUS + 1e-7
          : gap > 60 || (gap > 20 && Math.abs(bearing) > 60)
      )
        return [];
      const side: Detection["side"] =
        bearing < -20 ? "left" : bearing > 20 ? "right" : "ahead";
      return [
        {
          ...o,
          geometry: undefined,
          at: location,
          distance: gap,
          bearing,
          side,
          eta: speed > 0.2 ? gap / speed : null,
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))
    .filter((hit) => { if (seen.has(hit.id)) return false; seen.add(hit.id); return true; });
}
export function appendDetections(
  log: DetectionEvent[],
  seen: Set<string>,
  reading: Detection[],
  t: number,
) {
  for (const hit of reading) {
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    log.push({ ...hit, t });
  }
  return log;
}
