import type { FeatureCollection, Polygon, Position } from "geojson";
import { expect, it } from "vitest";
import { sharedGridLines } from "./useCityLayers";

it("draws shared grid edges without tracing the city limits or interior holes", () => {
  const left: Position[] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  const hole: Position[] = [[0.2, 0.2], [0.2, 0.4], [0.4, 0.4], [0.4, 0.2], [0.2, 0.2]];
  const right: Position[] = [[1, 0], [2, 0], [2, 1], [1, 1], [1, 0]];
  const grid: FeatureCollection<Polygon> = {
    type: "FeatureCollection",
    features: [[left, hole], [right]].map((coordinates) => ({
      type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates },
    })),
  };

  expect(sharedGridLines(grid)).toEqual({ type: "MultiLineString", coordinates: [[[1, 1], [1, 0]]] });
});
