import type { Map as CityMap } from "maplibre-gl";
import type { Coord } from "./routes";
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
