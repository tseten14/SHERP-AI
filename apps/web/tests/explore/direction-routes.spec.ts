import { expect, test } from "@playwright/test";
import {
  distanceText,
  durationText,
  fetchDirections,
  routeName,
} from "../../src/components/navigation/directions/requests";
import type { Journey, Place } from "../../src/components/navigation/routes";

const origin: Place = { name: "Munger", at: [-83.743153, 42.27467] };
const destination: Place = { name: "Hadley", at: [-83.73279, 42.27817] };
const trip: Journey = {
  points: [origin.at, [-83.741, 42.277], [-83.739, 42.278], destination.at],
  offsets: [0, 50, 400, 1250],
  turns: ["Thompson Street", "State Street", "University Avenue"].map(
    (name, i) => ({
      begin_shape_index: i,
      instruction: "Follow " + name,
      street_names: [name],
      time: 80,
    }),
  ),
  km: 1.25,
  seconds: 240,
};

const originalFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("directions use each travel profile separately and discard incompatible results", async () => {
  for (const [mode, costing, vehicle, type] of [
    ["car", "auto", "car", "car"],
    ["truck", "auto", "truck", "truck"],
    ["walk", "pedestrian", null, "foot"],
    ["cycle", "bicycle", null, "hybrid"],
  ] as const) {
    const calls: URLSearchParams[] = [];
    globalThis.fetch = async (input) => {
      calls.push(new URL(String(input), "http://localhost").searchParams);
      const routes = [type === "car" ? "truck" : "car", type].map(
        (travel_type, i) => ({
          ...trip,
          seconds: 120 + i,
          turns: [{ ...trip.turns[0], travel_type }],
        }),
      );
      return Response.json({ vehicle: vehicle ?? undefined, routes });
    };
    const routes = await fetchDirections(
      origin,
      destination,
      mode,
      new AbortController().signal,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].get("mode")).toBe(costing);
    expect(calls[0].get("vehicle")).toBe(vehicle);
    expect(calls[0].get("from")).toBe(origin.at.join(","));
    expect(calls[0].get("to")).toBe(destination.at.join(","));
    expect(routes.map((r) => r.seconds)).toEqual([121]);
  }
});

test("directions keep the fastest copy of a path and skip malformed alternatives", async () => {
  globalThis.fetch = async () =>
    Response.json({
      routes: [
        trip,
        {
          ...trip,
          seconds: 200,
          points: [
            origin.at,
            [-83.742, 42.276],
            trip.points[2],
            destination.at,
          ],
        },
        { ...trip, seconds: 180 },
        { ...trip, seconds: 60, points: [null, ...trip.points.slice(1)] },
        { ...trip, seconds: 90, offsets: [0, 80, 10, 100] },
        {
          ...trip,
          seconds: 120,
          turns: [{ ...trip.turns[0], begin_shape_index: 9 }],
        },
      ],
    });
  const routes = await fetchDirections(
    origin,
    destination,
    "cycle",
    new AbortController().signal,
  );
  expect(routes.map((r) => r.seconds)).toEqual([180, 200]);
});

test("directions preserve cancellation and report provider errors and mismatched profiles", async () => {
  const controller = new AbortController();
  const fetchTruck = () =>
    fetchDirections(origin, destination, "truck", controller.signal);
  globalThis.fetch = async () =>
    Response.json({ error: "No mapped truck route" }, { status: 422 });
  await expect(fetchTruck()).rejects.toThrow("No mapped truck route");
  globalThis.fetch = async () =>
    Response.json({ vehicle: "car", routes: [trip] });
  await expect(fetchTruck()).rejects.toThrow("different travel mode");
  globalThis.fetch = async () => {
    controller.abort();
    return Response.json({ vehicle: "truck", routes: [trip] });
  };
  await expect(fetchTruck()).rejects.toMatchObject({ name: "AbortError" });
});

test("directions name the main streets and format local distances and times", () => {
  expect(routeName(trip)).toBe("Via State Street & University Avenue");
  expect(routeName({ ...trip, turns: [] })).toBe("");
  expect(durationText(720)).toBe("12 min");
  expect(durationText(4200)).toBe("1 h 10");
  expect(durationText(3599)).toBe("1 h");
  expect(distanceText(trip)).toBe("0.8 mi");
  expect(distanceText({ ...trip, km: 0.03048 })).toBe("100 ft");
});
