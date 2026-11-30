import { frame, type Bounds, type Coord } from "./geo";

export const captureBounds: Bounds = [-83.753, 42.272, -83.733, 42.285];
export const canopyBounds: Bounds = [-83.7419, 42.2747, -83.7352, 42.2796];

/** North-west origin, x east and z south, with an extent in scene metres. */
export function captureWindow(center: Coord, bounds: Bounds) {
  const project = frame(center);
  const nw = project.toLocal([bounds[0], bounds[3]]);
  const se = project.toLocal([bounds[2], bounds[1]]);
  return { x: nw[0], z: nw[1], width: se[0] - nw[0], depth: se[1] - nw[1] };
}

export function captureCoverage(
  center: Coord,
  radius: number,
  bounds: Bounds = captureBounds,
) {
  // Narrow local raster extents permit a geographic bbox precheck across the dateline.
  const area = frame(center).bounds(radius);
  if (
    area[0] >= bounds[2] ||
    area[2] <= bounds[0] ||
    area[3] <= bounds[1] ||
    area[1] >= bounds[3]
  )
    return "outside";
  return area[0] >= bounds[0] &&
    area[1] >= bounds[1] &&
    area[2] <= bounds[2] &&
    area[3] <= bounds[3]
    ? "inside"
    : "partial";
}
