/** Checks that a multi-part footprint is hit-tested per part. */
import { describe, expect, it } from "vitest";
import { polygonIntersectsCircle } from "./circleSelect";

describe("polygonIntersectsCircle", () => {
  it("hits a wide part from its own middle when another part is far away", () => {
    const geom = {
      type: "MultiPolygon" as const,
      coordinates: [
        [[[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01], [0, 0]]],
        [[[10, 0], [20, 0], [20, 0.2], [10, 0.2], [10, 0]]],
      ],
    };
    // The circle crosses the long edge and misses both corners.
    expect(polygonIntersectsCircle(geom, -0.02, 14, 15_000)).toBe(true);
  });

  it("selects an edge hit when the roof center and all vertices are outside", () => {
    const geom = {
      type: "Polygon" as const,
      coordinates: [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]],
    };
    expect(polygonIntersectsCircle(geom, -0.00005, 0.0005, 10)).toBe(true);
  });

  it("ignores a circle inside a courtyard until it touches the roof", () => {
    const geom = {
      type: "Polygon" as const,
      coordinates: [
        [[0, 0], [0.002, 0], [0.002, 0.002], [0, 0.002], [0, 0]],
        [[0.0005, 0.0005], [0.0015, 0.0005], [0.0015, 0.0015], [0.0005, 0.0015], [0.0005, 0.0005]],
      ],
    };
    expect(polygonIntersectsCircle(geom, 0.001, 0.001, 20)).toBe(false);
    expect(polygonIntersectsCircle(geom, 0.001, 0.001, 60)).toBe(true);
  });

  it("does not select the empty gap between two parts", () => {
    const geom = {
      type: "MultiPolygon" as const,
      coordinates: [
        [[[-83.8, 42.28], [-83.799, 42.28], [-83.799, 42.281], [-83.8, 42.281], [-83.8, 42.28]]],
        [[[-83.7, 42.28], [-83.699, 42.28], [-83.699, 42.281], [-83.7, 42.281], [-83.7, 42.28]]],
      ],
    };
    expect(polygonIntersectsCircle(geom, 42.2805, -83.75, 30)).toBe(false);
    expect(polygonIntersectsCircle(geom, 42.2805, -83.7995, 30)).toBe(true);
  });
});
