import { expect, test } from "@playwright/test";
import { decode, indexRoute } from "../../src/components/navigation/routes";

test("route indexing rejects incomplete geometry and corrupt maneuver references", () => {
  const turn = { begin_shape_index: 0, instruction: "Start", time: 1 };
  // Two points a microdegree apart in longitude.
  const leg = {
    shape: "???A",
    maneuvers: [turn],
    summary: { time: 1, length: 0.0001 },
  };
  expect(indexRoute(leg).points).toEqual([
    [0, 0],
    [0.000001, 0],
  ]);
  expect(() => decode("_")).toThrow();
  expect(() =>
    indexRoute({ ...leg, maneuvers: [{ ...turn, begin_shape_index: 2 }] }),
  ).toThrow();
  expect(() =>
    indexRoute({ ...leg, summary: { time: Infinity, length: 1 } }),
  ).toThrow();
});
