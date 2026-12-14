import {
  area,
  featureCollection,
  kinks,
  lineString,
  point,
  polygon,
} from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";
import { distance, type Coord } from "./routes";

export type SurveyMode = "Inspect" | "Distance" | "Area";
export const maxSurveyPoints = 128;

export function surveyGeometry(vertices: Coord[], mode: SurveyMode) {
  const features: Feature[] = vertices.map((at) => point(at));
  let metres = 0;
  for (let i = 1; i < vertices.length; i++)
    metres += distance(vertices[i - 1], vertices[i]);
  let squareMetres: number | null = null;
  let invalid = false;
  let boundary: ReturnType<typeof polygon> | null = null;
  if (vertices.length > 1) features.push(lineString(vertices));
  if (mode === "Area" && vertices.length >= 3) {
    const first = vertices[0];
    const last = vertices[vertices.length - 1];
    const closed =
      vertices.length >= 4 && first[0] === last[0] && first[1] === last[1];
    // Close a copy for area calculations so undo still removes the last user-selected vertex.
    const shape = polygon([closed ? vertices : [...vertices, first]]);
    const surface = area(shape);
    invalid = kinks(shape).features.length > 0 || surface < 0.0001;
    if (!invalid) {
      boundary = shape;
      squareMetres = surface;
      metres += distance(last, first);
      features.push(shape);
    }
  }
  const data: FeatureCollection = featureCollection(features);
  return { data, metres, squareMetres, invalid, boundary };
}
