import { test, expect } from "@playwright/test";
import fixtures from "../fixtures/ann-arbor-turns.json";
import {
  distance,
  sample,
  type Coord,
  type Journey,
} from "../../src/components/navigation/routes";
import {
  chaseCamera,
  chaseFrame,
} from "../../src/components/navigation/chase-camera";
import { turnGuide } from "../../src/components/navigation/turn-guidance";
import { actors } from "../../src/components/navigation/actors";
// Two excerpts of the Stadium–North Campus Valhalla route, obtained November 23, 2026.
for (const leg of fixtures)
  test(leg.street, () => {
    const points = leg.points as Coord[],
      offsets = [0];
    for (let i = 1; i < points.length; i++)
      offsets.push(offsets[i - 1] + distance(points[i - 1], points[i]));
    const total = offsets.at(-1)!;
    const r: Journey = {
      points,
      offsets,
      seconds: total / 10,
      km: total / 1000,
      turns: [0, 3, 6].map((i) => ({
        begin_shape_index: i,
        instruction: leg.street,
        time: 1,
      })),
    };
    expect(sample(r, -0.5).at).toEqual(points[0]);
    expect(sample(r, 1.5).at).toEqual(points.at(-1));
    expect(sample(r, 1).next).toBe(-1);
    const atTurn = offsets[3] / total;
    expect(distance(sample(r, atTurn).at, points[3])).toBeLessThan(0.001);
    const before = sample(r, (offsets[3] - 0.05) / total),
      after = sample(r, (offsets[3] + 0.05) / total);
    expect(before.next).toBe(1);
    expect(after.next).toBe(2);
    expect(
      Math.abs(((after.bearing - before.bearing + 540) % 360) - 180),
    ).toBeLessThan(5);
    const scene = actors(r, 0);
    expect(scene.length).toBeGreaterThan(0);
    expect(scene).toEqual(actors(r, 0));
    for (const actor of scene) {
      expect(actor.range).toBeLessThanOrEqual(32);
      expect(
        Math.abs(distance(points[0], actor.at) - actor.range),
      ).toBeLessThan(0.1);
    }
  });

test("frames the upcoming turn and uses only the provided exit street", () => {
  const points: Coord[] = [
    [-83.749, 42.274],
    [-83.749, 42.272],
    [-83.746, 42.272],
  ];
  const junction = distance(points[0], points[1]);
  const total = junction + distance(points[1], points[2]);
  const route: Journey = {
    points,
    offsets: [0, junction, total],
    turns: [
      { begin_shape_index: 0, instruction: "Drive south.", time: 20 },
      {
        begin_shape_index: 1,
        instruction: "Turn left onto Example Street.",
        time: 20,
        street_names: ["Example Street"],
        bearing_after: 90,
      },
      { begin_shape_index: 2, instruction: "Arrive.", time: 0 },
    ],
    seconds: 40,
    km: total / 1000,
  };
  const far = chaseFrame(
    route,
    sample(route, 0),
    chaseCamera.pitch,
    chaseCamera.zoom,
  );
  const near = chaseFrame(
    route,
    sample(route, (junction - 35) / total),
    chaseCamera.pitch,
    chaseCamera.zoom,
  );
  expect(far.pitch).toBe(chaseCamera.pitch);
  expect(near.pitch).toBeLessThan(far.pitch);
  expect(near.zoom).toBeLessThan(far.zoom);
  expect(near.lead).toBeGreaterThan(far.lead);
  const approaching = turnGuide(route, (junction - 100) / total);
  expect(
    approaching.data.features.map((feature) => feature.properties?.kind),
  ).toEqual(["shaft", "tip", "label"]);
  expect(turnGuide(route, (junction + 8) / total).data.features).toHaveLength(
    1,
  );
  delete route.turns[1].street_names;
  const fallback = turnGuide(route, (junction - 100) / total);
  expect(fallback.direction).toBe("left");
  expect(fallback.data.features).toHaveLength(0);
});
