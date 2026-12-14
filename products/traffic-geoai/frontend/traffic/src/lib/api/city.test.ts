import { expect, it } from "vitest";
import { analyzeCityFeatures, inCity, signalsAlong } from "./city";

const center: [number, number] = [42.28, -83.74];
const line = {
  properties: {
    drive: true,
    subclass: "primary",
    source_id: "way/101",
    name: "Main",
    tags: '{"maxspeed":"25 mph","oneway":"yes"}',
  },
  geometry: {
    type: "LineString" as const,
    coordinates: [
      [-83.75, 42.28],
      [-83.73, 42.28],
    ] as [number, number][],
  },
};
function marker(id: number, lat: number, lon: number) {
  return {
    properties: { source_id: "node/" + id, subclass: "traffic_signals" },
    geometry: { type: "Point" as const, coordinates: [lon, lat] as [number, number] },
  };
}

it("requires coverage for the entire search disk", () => {
  expect(inCity(...center, 1)).toBe(true);
  expect(inCity(42.344, -83.74, 0.1)).toBe(false);
  expect(inCity(40.7128, -74.006, 0.1)).toBe(false);
});

it("clips street totals to the circle and preserves full way inspection", () => {
  const response = analyzeCityFeatures(
    [line, marker(1, 42.28, -83.74), marker(2, 42.2814, -83.7383)],
    center,
    0.1,
    "2026-11-22",
  );
  expect(response.data.roads.totalLength).toBeCloseTo(0.32187, 4);
  expect(response.data.oneWayRoads).toBe(1);
  expect(response.data.trafficSignals).toBe(1);
  expect(response.data.busStops).toBeNull();
  expect(response.data.congestionScore).toBeNull();
  const road = response.visualData.roadSegments[0];
  expect(road.coordinates[0]).toEqual([42.28, -83.75]);
  expect(road.lengthMeters).toBeGreaterThan(1500);
  expect(road.speedLimit).toBe("25 mph");
});

it("counts a signal only once per route and measures proximity between vertices", () => {
  const features = [marker(1, 42.2801, -83.74), marker(2, 42.2803, -83.74)];
  const markers = signalsAlong(
    [
      [42.28, -83.75],
      [42.28, -83.73],
      [42.28, -83.75],
    ],
    features,
  );
  expect(markers.map((m) => m.id)).toEqual([1]);
  expect(
    signalsAlong(
      [
        [42.29, -83.75],
        [42.29, -83.73],
      ],
      features,
    ),
  ).toEqual([]);
});
