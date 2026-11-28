import { expect, test } from "@playwright/test";
import type { Feature, LineString } from "geojson";
import { RoadDrive } from "../src/components/navigation/free-drive";
import { distance, type Coord } from "../src/components/navigation/routes";
import {
  angleDelta,
  speedLimit,
} from "../src/components/navigation/drive-model";
import { stepSeconds } from "../src/components/navigation/vehicle/dynamics";

const start: Coord = [-83.75, 42.28];

function road(
  end: Coord,
  from = start,
  kind = "primary",
  tags: Record<string, string> = {},
): Feature<LineString> {
  return {
    type: "Feature",
    properties: {
      class: "ground",
      subclass: kind,
      name: "Test Street",
      drive: true,
      tags: JSON.stringify({ oneway: "yes", ...tags }),
    },
    geometry: { type: "LineString", coordinates: [from, end] },
  };
}

test("manual pose and speed are independent of render cadence", () => {
  function simulate(framesPerSecond: number) {
    const car = new RoadDrive([road([-83.75, 42.288])], start, 0);
    for (let frame = 0; frame < framesPerSecond * 7; frame++)
      car.step(1 / framesPerSecond, 1, 0);
    return car.pose();
  }
  const at60 = simulate(60);
  for (const hz of [30, 120]) {
    const pose = simulate(hz);
    expect(distance(at60.at, pose.at)).toBeLessThan(0.001);
    expect(at60.motion.travel).toBeCloseTo(pose.motion.travel, 6);
    expect(pose.speed).toBeCloseTo(35 * 0.44704);
  }
  expect(speedLimit("25 mph", "primary")).toBeCloseTo(25 * 0.44704);
  expect(speedLimit(undefined, "residential")).toBeCloseTo(25 * 0.44704);
});

test("simulation speed advances time and brakes before reversing", () => {
  const roads = [road([-83.75, 42.288])];
  const manual = new RoadDrive(roads, start, 0);
  const preview = new RoadDrive(roads, start, 0);
  for (let i = 0; i < 30; i++) preview.step(stepSeconds, 1, 0, false, 4);
  for (let i = 0; i < 120; i++) manual.step(stepSeconds, 1, 0);
  expect(preview.pose().motion.travel).toBeCloseTo(
    manual.pose().motion.travel,
    1,
  );
  expect(preview.pose().speed).toBeCloseTo(manual.pose().speed, 1);

  const first = manual.step(stepSeconds, -1, 0);
  expect(first.motion.speed).toBeGreaterThan(0);
  expect(first.motion.braking).toBe(true);
  for (let i = 0; i < 120; i++) manual.step(stepSeconds, -1, 0);
  expect(manual.pose().motion.speed).toBeCloseTo(-3.6);
});

test("road following slows for a corner and interpolates heading through it", () => {
  const corner: Coord = [-83.75, 42.281];
  const car = new RoadDrive(
    [road(corner), road([-83.746, 42.281], corner)],
    start,
    0,
  );
  let bearing = car.pose().bearing;
  let entrySpeed = Infinity;
  let steepestYaw = 0;
  for (let i = 0; i < 60 * 16; i++) {
    const pose = car.step(1 / 60, 1, 0);
    if (Math.abs(angleDelta(pose.bearing, 45)) < 14)
      entrySpeed = Math.min(entrySpeed, pose.speed);
    steepestYaw = Math.max(
      steepestYaw,
      Math.abs(angleDelta(bearing, pose.bearing)),
    );
    bearing = pose.bearing;
  }
  expect(entrySpeed).toBeLessThan(6);
  expect(steepestYaw).toBeLessThan(8);
  expect(car.pose().at[0]).toBeGreaterThan(corner[0] + 0.0001);
});

test("procedural fallback drives when the GLB is unavailable", async ({
  page,
}) => {
  await page.route("**/ann-arbor-compact-v1.glb", (route) => route.abort());
  await page.goto("/map");
  await page
    .getByRole("button", { name: "3D ground view", exact: true })
    .click();
  await expect(page.getByText(/· 0 km\/h/)).toBeVisible();
  const rate = page.getByRole("combobox", { name: "Simulation speed" });
  await rate.selectOption("4");
  await rate.blur();
  await page.keyboard.down("ArrowUp");
  await expect(page.getByText(/· [1-9]\d* km\/h/)).toBeVisible();
  await page.keyboard.up("ArrowUp");
  await page.keyboard.down("Space");
  await expect(page.getByText(/· 0 km\/h/)).toBeVisible();
  await page.keyboard.up("Space");
  await page.getByText("Vehicle settings", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Car color" })
    .selectOption("#d46d43");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("ann-arbor-vehicle-v1") ?? "{}")
            .paint,
      ),
    )
    .toBe("#d46d43");
});

test("route preview can hand control back to navigation near the route", async ({
  page,
}) => {
  const points: Coord[] = [
    [-83.751, 42.2752],
    [-83.75, 42.2752],
    [-83.745, 42.2752],
  ];
  const offsets = [0, distance(points[0], points[1])];
  offsets.push(offsets[1] + distance(points[1], points[2]));
  await page.route("**/api/map/route?*", (route) =>
    route.fulfill({
      json: {
        routes: [
          {
            points,
            offsets,
            turns: [
              {
                begin_shape_index: 0,
                instruction: "Drive east",
                street_names: ["East William Street"],
                time: 0,
              },
            ],
            seconds: 80,
            km: offsets.at(-1)! / 1000,
          },
        ],
      },
    }),
  );
  await page.goto("/map");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Navigate").click();
  await button("Calculate route").click();
  await button("Start 3D Navigation").click();
  await button("Fast preview").click();
  await expect(
    page.getByRole("combobox", { name: "Speed", exact: true }),
  ).toHaveValue("8");
  await button("Fast preview").click();
  await expect(
    page.getByRole("combobox", { name: "Speed", exact: true }),
  ).toHaveValue("1");
  await button("Take manual control").click();
  await expect(
    page.getByRole("button", { name: "Brake", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/· \d+ km\/h/)).toBeVisible();
  await button("Return to route").click();
  await expect(button("Pause")).toBeVisible();
  await expect(page.getByLabel("Vehicle speed")).toBeVisible();
});
