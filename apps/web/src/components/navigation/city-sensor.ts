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
    objects.map((o) => ({
      ...o,
      minX: o.at[0],
      maxX: o.at[0],
      minY: o.at[1],
      maxY: o.at[1],
    })),
  );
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
  const dy = 60.2 / 111195,
    dx = dy / Math.cos((at[1] * Math.PI) / 180);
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
      const gap = distance(at, o.at),
        bearing = angleDelta(heading, direction(at, o.at));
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
          distance: gap,
          bearing,
          side,
          eta: speed > 0.2 ? gap / speed : null,
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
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
