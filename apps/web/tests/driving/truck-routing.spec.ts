import { expect, test } from "@playwright/test";
import { GET } from "../../src/app/api/map/route/route";
import { distance, type Coord } from "../../src/components/navigation/routes";
import { frame } from "../../src/features/realworld/geo";
import { loadedSemitrailer } from "../../src/features/realworld/player-vehicle";
import { routeProfile } from "../../src/features/realworld/route-profile";
import { leadStopScenario } from "../../src/features/realworld/traffic-scenario";

const origin: Coord = [-83.743153, 42.27467];
const destination: Coord = [-83.73279, 42.27817];

function encode(points: Coord[]) {
  let lat = 0;
  let lon = 0;
  let shape = "";
  for (const [x, y] of points) {
    const nextLat = Math.round(y * 1e6);
    const nextLon = Math.round(x * 1e6);
    for (const delta of [nextLat - lat, nextLon - lon]) {
      let value = delta < 0 ? ~(delta << 1) : delta << 1;
      while (value >= 32) {
        shape += String.fromCharCode((32 | (value & 31)) + 63);
        value >>>= 5;
      }
      shape += String.fromCharCode(value + 63);
    }
    lat = nextLat;
    lon = nextLon;
  }
  return shape;
}

function providerTrip(points: Coord[], travelType = "truck") {
  return {
    trip: {
      legs: [
        {
          shape: encode(points),
          maneuvers: [
            {
              begin_shape_index: 0,
              instruction: "Head north",
              time: 60,
              travel_type: travelType,
            },
          ],
          summary: { time: 60, length: 1 },
        },
      ],
    },
  };
}

test("a road closure preserves truck costing and rejects invalid exclusions before routing", async () => {
  const original = globalThis.fetch;
  const calls: unknown[] = [];
  const url = `http://localhost/api/map/route?from=${origin}&to=${destination}&vehicle=truck`;
  try {
    globalThis.fetch = async (input) => {
      calls.push(JSON.parse(new URL(input as URL).searchParams.get("json")!));
      return Response.json(providerTrip([origin, destination]));
    };
    for (const avoid of ["", "0,0", "-83.74,", "-83.74,42.27&mode=bicycle"]) {
      expect((await GET(new Request(`${url}&avoid=${avoid}`))).status).toBe(400);
    }
    expect(calls).toHaveLength(0);
    expect((await GET(new Request(`${url}&avoid=-83.74,42.27`))).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      costing: "truck",
      costing_options: { truck: { height: loadedSemitrailer.height, axle_count: 5 } },
      exclude_locations: [{ lon: -83.74, lat: 42.27 }],
    });
  } finally {
    globalThis.fetch = original;
  }
});

test("truck routing sends loaded semitrailer limits and only returns nearby truck routes", async () => {
  const fetchOriginal = globalThis.fetch;
  const calls: Record<string, unknown>[] = [];
  const request = (vehicle: string) =>
    new Request(
      `http://localhost/api/map/route?from=${origin}&to=${destination}&vehicle=${vehicle}`,
    );
  try {
    globalThis.fetch = async (input) => {
      const json = new URL(input as URL).searchParams.get("json")!;
      calls.push(JSON.parse(json));
      return Response.json({
        ...providerTrip([[-83.75, 42.27467], destination]),
        alternates: [
          providerTrip([origin, destination], "car"),
          providerTrip([origin, destination]),
        ],
      });
    };
    const response = await GET(request("truck"));
    expect(response.status).toBe(200);
    const { routes } = await response.json();
    expect(routes).toHaveLength(1);
    expect(distance(routes[0].points[0], origin)).toBeLessThan(1);
    expect(calls[0]).toMatchObject({
      costing: "truck",
      alternates: 2,
      locations: [origin, destination].map(() => ({
        search_cutoff: 100,
        search_filter: { exclude_restricted: true },
      })),
      costing_options: {
        truck: {
          height: loadedSemitrailer.height,
          width: loadedSemitrailer.width,
          length: loadedSemitrailer.length,
          weight: 36.287,
          axle_load: 9.07,
          axle_count: 5,
        },
      },
    });
    await GET(request("car"));
    expect(calls[1]).toMatchObject({
      costing: "auto",
      locations: [origin, destination].map(([lon, lat]) => ({ lon, lat })),
    });
    expect(calls[1]).not.toHaveProperty("costing_options");

    globalThis.fetch = async () =>
      Response.json({ error_code: 442 }, { status: 400 });
    const unavailable = await GET(request("truck"));
    expect(unavailable.status).toBe(422);
    expect(await unavailable.json()).toMatchObject({
      error: expect.stringContaining("No mapped truck route"),
    });
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("a disconnected campus path retries nearby without changing the travel mode", async () => {
  const original = globalThis.fetch;
  const url = `http://localhost/api/map/route?from=${origin}&to=${destination}`;
  try {
    for (const mode of ["pedestrian", "bicycle"]) {
      const calls: Record<string, unknown>[] = [];
      const nearby: Coord = [destination[0] - 0.0008, destination[1]];
      const type = mode === "pedestrian" ? "foot" : "hybrid";
      globalThis.fetch = async (input) => {
        calls.push(JSON.parse(new URL(input as URL).searchParams.get("json")!));
        if (calls.length === 1)
          return Response.json({ error_code: 442 }, { status: 400 });
        return Response.json({
          ...providerTrip([origin, nearby], type),
          alternates: [providerTrip([origin, [-83.74, 42.27]], type)],
        });
      };
      const response = await GET(new Request(url + "&mode=" + mode));
      const { routes } = await response.json();
      expect(routes).toHaveLength(1);
      expect(distance(routes[0].points.at(-1), nearby)).toBeLessThan(1);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({
        costing: mode,
        locations: [origin, destination].map(([lon, lat]) => ({ lon, lat })),
      });
      expect(calls[1]).toMatchObject({
        costing: mode,
        locations: [origin, destination].map(([lon, lat]) => ({
          lon, lat, radius: 125, search_cutoff: 125,
        })),
      });
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("routing retains usable alternatives when a provider response contains invalid legs", async () => {
  const fetchOriginal = globalThis.fetch;
  const request = new Request(
    `http://localhost/api/map/route?from=${origin}&to=${destination}`,
  );
  const valid = providerTrip([origin, destination], "car");
  const malformedNames = structuredClone(valid);
  Object.assign(malformedNames.trip.legs[0].maneuvers[0], {
    street_names: ["Example Street", null],
  });
  try {
    globalThis.fetch = async () =>
      Response.json({ trip: { legs: [] }, alternates: [malformedNames, valid] });
    const result = await GET(request);
    expect(result.status).toBe(200);
    const { routes } = await result.json();
    expect(routes).toHaveLength(1);
    expect(routes[0].points).toEqual([origin, destination]);
    expect(routes[0].turns[0]).not.toHaveProperty("street_names");

    globalThis.fetch = async () => Response.json(malformedNames);
    expect((await GET(request)).status).toBe(503);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("the semitrailer brakes before a turn and holds speed while the trailer clears it", () => {
  const local = frame(origin);
  const trip = {
    points: [local.toGeo(0, 0), local.toGeo(0, -200), local.toGeo(200, -200)],
    offsets: [0, 200, 400],
    turns: [],
    seconds: 30,
    km: 0.4,
  };
  const truck = routeProfile(trip, loadedSemitrailer)!;
  const car = routeProfile(trip)!;
  function speedAt(profile: typeof truck, metres: number) {
    let lo = 0;
    let hi = profile.duration;
    for (let i = 0; i < 28; i++) {
      const middle = (lo + hi) / 2;
      if (profile.at(middle).progress < metres / 400) lo = middle;
      else hi = middle;
    }
    return profile.at(hi).speed;
  }
  expect(speedAt(truck, 10)).toBeLessThan(speedAt(car, 10));
  expect(speedAt(truck, 180)).toBeLessThan(speedAt(car, 180));
  expect(speedAt(truck, 210)).toBeLessThanOrEqual(5);
  expect(truck.duration).toBeGreaterThan(car.duration);
  expect(truck.at(truck.duration)).toEqual({ speed: 0, progress: 1 });

  const leadStop = leadStopScenario(400, 30, loadedSemitrailer)!;
  const stopped = Array.from({ length: 400 }, (_, i) => leadStop.at(i / 10)).find(
    (step) => step.leadPhase === "Stopped" && step.speed === 0,
  );
  expect(stopped?.gap).toBeCloseTo(12);
});

test("the truck planner shows a roadside arrival and clears the route on vehicle change", async ({
  page,
}) => {
  const arrival = frame(destination).toGeo(45, 0);
  const points = [origin, arrival];
  await page.route("**/api/realworld/world?*", (request) =>
    request.fulfill({
      json: {
        source: "ann-arbor-archive",
        truncated: false,
        features: [{
          type: "Feature",
          properties: { id: "truck-route", source: "fixture", class: "ground", subclass: "primary", drive: true },
          geometry: { type: "LineString", coordinates: points },
        }],
      },
    }),
  );
  await page.route("**/api/map/route?*", async (route) => {
    expect(new URL(route.request().url()).searchParams.get("vehicle")).toBe(
      "truck",
    );
    await route.fulfill({
      json: {
        vehicle: "truck",
        routes: [
          {
            points,
            offsets: [0, distance(origin, arrival)],
            turns: [],
            seconds: 90,
            km: 1,
          },
        ],
      },
    });
  });
  await page.goto("/maps/realworld-simulation");
  const vehicle = page.getByRole("combobox", { name: "Player vehicle" });
  await expect(vehicle).toBeEnabled({ timeout: 35_000 });
  await vehicle.selectOption("truck");
  await page.getByRole("button", { name: "Calculate route" }).click();
  const arrivalNote = page.getByText("Truck route ends 45 m from the destination on a mapped road.");
  await expect(arrivalNote).toBeVisible();
  await vehicle.selectOption("car");
  await expect(arrivalNote).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start route" })).toHaveCount(0);
});
