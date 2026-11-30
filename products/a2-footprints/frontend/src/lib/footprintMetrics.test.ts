import { describe, expect, it } from "vitest";
import { footprintMetrics } from "./footprintMetrics";

describe("mapped footprint measurements", () => {
  const outer = [[0,0],[0.001,0],[0.001,0.001],[0,0.001],[0,0]];
  const hole = [[0.0001,0.0001],[0.0002,0.0001],[0.0002,0.0002],[0.0001,0.0002],[0.0001,0.0001]];
  it("subtracts courtyard area and counts its boundary for multipart footprints", () => {
    const rings = footprintMetrics({type:"MultiPolygon", coordinates:[[outer,hole],[outer.map(([x,y])=>[x+1,y])]]});
    expect(rings?.area).toBeCloseTo(24605.08, -1);
    expect(rings?.perimeter).toBeCloseTo(934.04, 0);
    expect(rings).toMatchObject({parts:2, holes:1});
  });
  it("withholds metrics for invalid rings", () => {
    expect(footprintMetrics({type:"Polygon", coordinates:[outer.slice(1)]})).toBeNull();
  });
});
