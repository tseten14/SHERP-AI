import { bboxClip, featureCollection, union } from "@turf/turf";
import type { Feature, Polygon, MultiPolygon } from "geojson";
import type { WorldFeature, Bounds } from "./geo";

export type Fragment = {
  record: WorldFeature;
  tile: Bounds;
  complete: boolean;
};

export function assemble(parts: Fragment[]): WorldFeature {
  const whole = parts.find((p) => p.complete);
  if (whole || parts.length === 1) return (whole ?? parts[0]).record;
  const first = parts[0].record;
  if (first.geometry.type.includes("Polygon")) {
    const merged = union(
      featureCollection(
        parts.map(({ record }) => record as Feature<Polygon | MultiPolygon>),
      ),
    );
    if (merged) return { ...first, geometry: merged.geometry };
  }
  if (first.geometry.type.includes("LineString")) {
    const lines = parts.flatMap(({ record, tile }) => {
      const clipped = bboxClip(
        record as Feature<GeoJSON.LineString | GeoJSON.MultiLineString>,
        tile,
      ).geometry;
      return (
        clipped.type === "LineString"
          ? [clipped.coordinates]
          : clipped.type === "MultiLineString"
            ? clipped.coordinates
            : []
      ).filter((line) => line.length > 1);
    });
    if (lines.length)
      return {
        ...first,
        geometry: { type: "MultiLineString" as const, coordinates: lines },
      };
  }
  return first;
}
