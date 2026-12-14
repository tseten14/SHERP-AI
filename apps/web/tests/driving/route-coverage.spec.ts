import { expect, test } from "@playwright/test";
import { distance, type Journey } from "../../src/components/navigation/routes";
import { campus, frame, type Coord, type XY } from "../../src/features/realworld/geo";
import type { Road } from "../../src/features/realworld/geometry";
import { unmappedRouteStart } from "../../src/features/realworld/route-coverage";
import { chooseSceneRadius } from "../fixtures/scene-radius";

const center: Coord = [-83.74059, 42.27858];
const local = frame(center);

function route(localPoints: XY[]) {
  const points = localPoints.map(([x, z]) => local.toGeo(x, z));
  const offsets = [0];
  for (let i = 1; i < points.length; i++)
    offsets.push(offsets[i - 1] + distance(points[i - 1], points[i]));
  return { points, offsets };
}

test("a long gap stays unmapped across footways and perpendicular streets", () => {
  const roads: Road[] = [
    {
      drive: true,
      points: [
        [-180, 0],
        [-120, 0],
      ],
    },
    {
      drive: true,
      points: [
        [180, 0],
        [280, 0],
      ],
    },
    {
      drive: true,
      points: [
        [0, -80],
        [0, 80],
      ],
    },
    {
      drive: true,
      ambientClosed: true,
      points: [
        [-120, 0],
        [180, 0],
      ],
    },
    {
      drive: false,
      kind: "sidewalk",
      points: [
        [-120, 0],
        [180, 0],
      ],
    },
  ];
  const firstGap = unmappedRouteStart(
    route([
      [-180, 0],
      [280, 0],
    ]),
    {
      center,
      radius: 500,
      roads,
    },
  );
  expect(firstGap).toBeGreaterThan(60);
  expect(firstGap).toBeLessThan(70);
});

test("direction matters and short gaps between road segments are tolerated", () => {
  const roads: Road[] = [
    {
      drive: true,
      oneway: -1,
      points: [
        [-100, 0],
        [-7, 0],
      ],
    },
    {
      drive: true,
      oneway: -1,
      points: [
        [7, 0],
        [100, 0],
      ],
    },
  ];
  const scene = { center, radius: 150, roads };
  expect(
    unmappedRouteStart(
      route([
        [100, 0],
        [-100, 0],
      ]),
      scene,
    ),
  ).toBeUndefined();
  expect(
    unmappedRouteStart(
      route([
        [-100, 0],
        [100, 0],
      ]),
      scene,
    ),
  ).toBe(0);
});

test("window edges defer the check and in-window gaps use original route offsets", () => {
  const trip = route([
    [-350, 0],
    [350, 0],
  ]);
  const radius = 150;
  const roads: Road[] = [
    {
      drive: true,
      points: [
        [-150, 0],
        [150, 0],
      ],
    },
  ];
  expect(unmappedRouteStart(trip, { center, radius, roads })).toBeUndefined();
  expect(
    unmappedRouteStart(trip, { center, radius, roads: [] }),
  ).toBeUndefined();

  const otherStreet: Road = {
    drive: true,
    points: [
      [-150, 30],
      [150, 30],
    ],
  };
  const firstGap = unmappedRouteStart(trip, {
    center,
    radius,
    roads: [otherStreet],
  });
  expect(firstGap).toBeCloseTo(211.5, 0);
  expect(unmappedRouteStart(trip, {
    center,
    radius,
    roads: [otherStreet],
    missing: 1,
  })).toBeUndefined();
});

test("online playback selects a mapped alternate and rejects an all-unmapped response", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const projection = frame(campus);
  const west: XY = [0, 0];
  const east: XY = [170, 0];
  const alternate: XY[] = [west, [0, 50], [170, 50], east];
  function journey(path: XY[], seconds: number): Journey {
    const points = path.map(([x, z]) => projection.toGeo(x, z));
    const offsets = [0];
    for (let i = 1; i < points.length; i++)
      offsets.push(offsets[i - 1] + distance(points[i - 1], points[i]));
    return { points, offsets, seconds, km: offsets.at(-1)! / 1000, turns: [] };
  }
  const missingRoad = journey([west, east], 15);
  const mappedRoad = journey(alternate, 30);
  await page.route("**/api/realworld/world?*", (request) =>
    request.fulfill({
      json: {
        source: "ann-arbor-archive",
        truncated: true,
        features: [
          {
            type: "Feature",
            properties: { id: "road", source: "fixture", class: "ground", subclass: "secondary", drive: true },
            geometry: { type: "LineString", coordinates: mappedRoad.points },
          },
          {
            type: "Feature",
            properties: { id: "sidewalk", source: "fixture", class: "ground", subclass: "footway", drive: false },
            geometry: { type: "LineString", coordinates: missingRoad.points },
          },
        ],
      },
    }),
  );
  let options = [missingRoad, mappedRoad];
  await page.route("**/api/map/route?*", (request) =>
    request.fulfill({ json: { routes: options } }),
  );
  await page.goto("/maps/realworld-simulation");
  const calculate = page.getByRole("button", { name: "Calculate route" });
  await calculate.click({ timeout: 30_000 });
  await expect(page.getByText("Showing routes supported by the loaded map.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start route" })).toBeVisible();

  options = [missingRoad];
  await calculate.click();
  await expect(page.getByText(/routing service returned roads missing from this map/)).toBeVisible();
  await expect(page.getByLabel("Route progress")).toHaveCount(0);
});

test("seeking into a streamed scene stops before an unmapped stretch", async ({ page }) => {
  test.setTimeout(60_000);
  const origin: Coord = [-83.743153, 42.27467];
  const projection = frame(origin);
  const route = {
    points: [origin, projection.toGeo(500, 0)],
    offsets: [0, 500],
    seconds: 40,
    km: 0.5,
    turns: [],
  } satisfies Journey;
  await page.route("**/api/realworld/world?*", (request) =>
    request.fulfill({
      json: {
        source: "ann-arbor-archive",
        truncated: false,
        features: [{
          type: "Feature",
          properties: { id: "road", source: "fixture", class: "ground", subclass: "secondary", drive: true },
          geometry: { type: "LineString", coordinates: [origin, projection.toGeo(270, 0)] },
        }],
      },
    }),
  );
  await page.route("**/api/map/route?*", (request) =>
    request.fulfill({ json: { routes: [route] } }),
  );
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 250);
  await page.getByRole("button", { name: "Calculate route" }).click();
  const progress = page.getByLabel("Route progress");
  await progress.fill("0.7");
  await expect(page.getByText("A road on this route is missing from the loaded map.")).toBeVisible({ timeout: 20_000 });
  expect(Number(await progress.inputValue())).toBeGreaterThan(0.4);
  expect(Number(await progress.inputValue())).toBeLessThan(0.65);
});
