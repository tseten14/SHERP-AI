import { expect, test } from "@playwright/test";
import {
  campus,
  frame,
  type WorldFeature,
  type XY,
} from "../../src/features/realworld/geo";
import { geometry } from "../../src/features/realworld/geometry";

test("doors align to ground-floor entrance nodes and facade geometry regardless of source order", () => {
  const local = frame(campus);
  const points: XY[] = [
    [-10, -10],
    [0, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
    [-10, -10],
  ];
  const wall: WorldFeature = {
    type: "Feature",
    properties: { id: "test-building", class: "buildings", height_m: 8 },
    geometry: {
      type: "Polygon",
      coordinates: [points.map(([x, z]) => local.toGeo(x, z))],
    },
  };
  const node = (
    x: number,
    z: number,
    tags: Record<string, string> = {},
  ): WorldFeature => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: local.toGeo(x, z) },
    properties: { class: "addresses", subclass: "entrance", tags },
  });
  const entries = [
    node(0, -10, { width: "1.6 m" }),
    node(0, -10),
    node(0, 0),
    node(5, 10, { level: "2" }),
    node(9.95, -10),
    node(0, 10, { entrance: "no" }),
  ];
  for (const source of [
    [wall, ...entries],
    [...entries, wall],
  ]) {
    const result = geometry(campus, 100, source, () => 3);
    expect(result.counts.renderedEntrances).toBe(1);
    const verts = result.meshes
      .filter((m) => m.kind === "entrance")
      .flatMap((m) => Array.from(m.positions));
    expect(verts.length).toBe(3 * 6 * 3);
    const xs = verts.filter((_, i) => i % 3 === 0),
      ys = verts.filter((_, i) => i % 3 === 1),
      zs = verts.filter((_, i) => i % 3 === 2);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1.71, 2);
    expect(Math.min(...ys)).toBeCloseTo(3, 5);
    expect(Math.max(...zs)).toBeLessThan(-10);
  }
  expect(geometry(campus, 100, [wall], () => 0).counts.renderedEntrances).toBe(
    0,
  );
  expect(geometry(campus, 100, entries, () => 0).counts.renderedEntrances).toBe(
    0,
  );
});
