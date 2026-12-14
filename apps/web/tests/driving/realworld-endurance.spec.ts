import { expect, test } from "@playwright/test";
import { TrafficNetwork } from "../../src/features/realworld/traffic-network";
import type { Road } from "../../src/features/realworld/geometry";

test("busy traffic stays in bounds and keeps moving for one simulated hour", () => {
  // Closed, one-way blocks avoid artificial dead ends. The separate walking
  // paths allow the same trial to exercise the maximum population of each type.
  const roads: Road[] = [];
  for (let block = 0; block < 10; block++) {
    for (const drive of [true, false]) {
      const x = block * 140 + (drive ? 0 : 8);
      const z = drive ? 0 : 8;
      const side = drive ? 100 : 84;
      roads.push({
        drive,
        kind: drive ? "residential" : "footway",
        oneway: 1,
        lanes: 2,
        points: [
          [x, z],
          [x + side, z],
          [x + side, z + side],
          [x, z + side],
          [x, z],
        ],
      });
    }
  }
  const traffic = new TrafficNetwork(roads, []);
  traffic.setDensity(2);
  expect(traffic.actors).toHaveLength(48);
  const ids = traffic.actors.map((actor) => actor.id);
  for (let minute = 0; minute < 60; minute++) {
    for (let tick = 0; tick < 3600; tick++) traffic.step(1 / 60);
    expect(traffic.actors.map((actor) => actor.id)).toEqual(ids);
    for (const actor of traffic.actors) {
      expect(Number.isFinite(actor.x + actor.z + actor.yaw)).toBe(true);
      expect(actor.along).toBeGreaterThanOrEqual(0);
      expect(actor.along).toBeLessThanOrEqual(actor.edge.length);
    }
    // Sampling separately prevents a stalled vehicle population from passing
    // just because some pedestrians can still move.
    for (const drive of [true, false])
      expect(
        traffic.actors.some((a) => a.edge.drive === drive && a.speed > 0.5),
      ).toBe(true);
  }
  expect(traffic.seconds).toBeCloseTo(3600, 5);
});
