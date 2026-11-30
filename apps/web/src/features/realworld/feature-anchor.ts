import { coordEach, feature, pointOnFeature } from "@turf/turf";
import type { Geometry } from "geojson";
import { wrap, type Coord } from "./geo";

/** In a scene straddling the dateline, a planar centroid/extent must operate on a
 * continuous longitude interval. Otherwise a small footprint can anchor near Greenwich. */
export function featureAnchor(geometry: Geometry): Coord {
  if (geometry.type === "Point")
    return [geometry.coordinates[0], geometry.coordinates[1]];
  let firstLongitude: number | undefined;
  let crosses = false;
  coordEach(geometry, ([lon]) => {
    firstLongitude ??= lon;
    if (Math.abs(lon - firstLongitude) > 180) {
      crosses = true;
      return false;
    }
  });
  let shape = geometry;
  if (crosses && firstLongitude != null) {
    const reference = firstLongitude;
    shape = structuredClone(geometry);
    coordEach(shape, (p) => {
      p[0] = reference + wrap(p[0] - reference);
    });
  }
  const [lon, lat] = pointOnFeature(feature(shape)).geometry.coordinates;
  return [crosses ? wrap(lon) : lon, lat];
}
