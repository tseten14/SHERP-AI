import type { Map as CityMap } from "maplibre-gl";
import { distance, type Coord, type Journey } from "./routes";
export type StreetContext = {
  at: Coord;
  raw?: Coord;
  matched?: Coord;
  label?: string;
  id?: string;heading?:number;
};
export function offsetMeters(
  at: Coord,
  bearing: number,
  meters: number,
): Coord {
  const a = (bearing * Math.PI) / 180;
  return [
    at[0] +
      (Math.sin(a) * meters) / (111320 * Math.cos((at[1] * Math.PI) / 180)),
    at[1] + (Math.cos(a) * meters) / 111320,
  ];
}
export function streetCamera(
  map: CityMap,
  at: Coord,
  bearing: number,
  behind = false,
) {
  const eye = behind ? offsetMeters(at, bearing, -12) : at;
  return map.calculateCameraOptionsFromCameraLngLatAltRotation(
    eye,
    (map.queryTerrainElevation(eye) ?? 0) + (behind ? 4.2 : 1.65),
    bearing,
    behind ? 77 : 85,
  );
}
// Project onto the nearest road segment for contextual guidance only.
export function locateOnRoute(route: Journey, at: Coord) {
  let best = Infinity,
    along = 0;
  const scale = Math.cos((at[1] * Math.PI) / 180);
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1],
      b = route.points[i],
      dx = (b[0] - a[0]) * scale,
      dy = b[1] - a[1];
    const f = Math.max(
      0,
      Math.min(
        1,
        ((at[0] - a[0]) * scale * dx + (at[1] - a[1]) * dy) /
          (dx * dx + dy * dy || 1),
      ),
    );
    const gap = distance(at, [a[0] + (b[0] - a[0]) * f, a[1] + dy * f]);
    if (gap < best) {
      best = gap;
      along =
        route.offsets[i - 1] + f * (route.offsets[i] - route.offsets[i - 1]);
    }
  }
  return { gap: best, along };
}
