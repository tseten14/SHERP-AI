import {
  area,
  bbox,
  bboxPolygon,
  buffer,
  featureCollection,
  length,
  lineString,
  point,
  polygon,
} from "@turf/turf";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { Coord } from "./routes";
export type Tool = "Inspect" | "Distance" | "Area" | "Buffer" | "Bounds";
export function drawing(points: Coord[], tool: Tool, radius: number) {
  const features: Feature[] = points.map((p) => point(p));
  let label = "";
  if (tool === "Buffer" && points.length) {
    const circle = buffer(point(points.at(-1)!), radius, { units: "meters" });
    if (circle) features.push(circle);
    label = radius + " m radius";
  }
  if (points.length >= 2) {
    const line = lineString(points);
    if (tool === "Distance") {
      features.push(line);
      label = length(line, { units: "kilometers" }).toFixed(3) + " km";
    }
    if (
      tool === "Bounds" &&
      points[0][0] !== points.at(-1)![0] &&
      points[0][1] !== points.at(-1)![1]
    ) {
      const bounds = bbox(line);
      features.push(bboxPolygon(bounds));
      label = bounds.map((x) => x.toFixed(5)).join(", ");
    }
    if (tool === "Area" && points.length >= 3) {
      const poly = polygon([[...points, points[0]]]);
      features.push(poly);
      label = Math.round(area(poly)).toLocaleString() + " m²";
    }
  }
  return { data: featureCollection(features), label };
}
export function imported(text: string): FeatureCollection {
  const input = JSON.parse(text);
  const items =
    input?.type === "FeatureCollection"
      ? input.features
      : input?.type === "Feature"
        ? [input]
        : [{ type: "Feature", geometry: input }];
  if (!Array.isArray(items) || items.length > 5000) throw Error();
  function coords(c: unknown, depth: number): boolean {
    if (!Array.isArray(c) || !c.length) return false;
    if (depth === 0)
      return (
        c.length >= 2 &&
        c.every(Number.isFinite) &&
        Math.abs(c[0]) <= 180 &&
        Math.abs(c[1]) <= 90
      );
    return c.every((v) => coords(v, depth - 1));
  }
  const depth: Record<string, number> = {
    Point: 0,
    MultiPoint: 1,
    LineString: 1,
    MultiLineString: 2,
    Polygon: 2,
    MultiPolygon: 3,
  };
  function closedRing(ring: number[][]) {
    const first = ring[0];
    const last = ring.at(-1)!;
    return (
      ring.length >= 4 &&
      first.length === last.length &&
      first.every((value, i) => value === last[i])
    );
  }
  const features = items.map((f) => {
    const g = f?.geometry;
    if (
      f?.type !== "Feature" ||
      !g ||
      !Object.hasOwn(depth, g.type) ||
      !coords(g.coordinates, depth[g.type])
    )
      throw Error();
    const c = g.coordinates;
    if (
      (g.type === "LineString" && c.length < 2) ||
      (g.type === "MultiLineString" &&
        c.some((line: number[][]) => line.length < 2)) ||
      (g.type === "Polygon" && !c.every(closedRing)) ||
      (g.type === "MultiPolygon" &&
        !c.every((poly: number[][][]) => poly.every(closedRing)))
    )
      throw Error();
    return {
      type: "Feature" as const,
      geometry: g as Geometry,
      properties: {},
    };
  });
  return featureCollection(features);
}
