import { test, expect } from "@playwright/test";
import {
  sense,
  sensorIndex,
  appendDetections,
  type DetectionEvent,
} from "../../src/components/navigation/city-sensor";
import type { SensorObject } from "../../src/components/navigation/city-objects";
import {
  buildDriveProfile,
  profileDistance,
} from "../../src/components/navigation/drive-model";
import { distance, type Coord } from "../../src/components/navigation/routes";

const origin: Coord = [-83.74, 42.28];
function position(metres: number, degrees: number): Coord {
  const angle = (degrees * Math.PI) / 180;
  return [
    origin[0] +
      (Math.sin(angle) * metres) /
        (111195 * Math.cos((origin[1] * Math.PI) / 180)),
    origin[1] + (Math.cos(angle) * metres) / 111195,
  ];
}
function item(id: string, metres: number, degrees: number): SensorObject {
  return {
    id,
    source_id: id,
    source: "osm",
    class: "traffic",
    subclass: "stop",
    at: position(metres, degrees),
  };
}
test("forward cone, surround radius, bearing wrap and stationary ETA", () => {
  const index = sensorIndex([
    item("front", 59, 1),
    item("left", 50, 302),
    item("side", 25, 65),
    item("behind", 19, 180),
    item("far", 61, 0),
    item("rear", 21, 181),
  ]);
  const reading = sense(index, origin, 359, 0);
  expect(reading.map((x) => x.id)).toEqual(["behind", "left", "front"]);
  expect(reading[1].side).toBe("left");
  expect(reading[2].eta).toBeNull();
});
test("route detections preserve first encounter order across repeated samples", () => {
  const index = sensorIndex([item("second", 110, 0), item("first", 42, 0)]);
  const log: DetectionEvent[] = [],
    seen = new Set<string>();
  for (const [t, m] of [
    [0, 0],
    [1, 20],
    [2, 56],
    [3, 90],
  ]) {
    appendDetections(log, seen, sense(index, position(m, 0), 0, 10), t);
  }
  expect(log.map((hit) => [hit.id, hit.t])).toEqual([
    ["first", 0],
    ["second", 2],
  ]);
});
test("playback holds at mapped signals for 2.5 simulated seconds", () => {
  const end = position(100, 0),
    total = distance(origin, end);
  const profile = buildDriveProfile(
    {
      points: [origin, end],
      offsets: [0, total],
      seconds: 10,
      km: 0.1,
      turns: [],
    },
    [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: position(51, 0) },
        properties: {
          id: "signal",
          class: "traffic",
          subclass: "traffic_signals",
        },
      },
    ],
  );
  const i = profile.samples.findIndex(
    (s, i, a) => i > 0 && s.metres === a[i - 1].metres,
  );
  expect(i).toBeGreaterThan(0);
  expect(
    profile.samples[i].seconds - profile.samples[i - 1].seconds,
  ).toBeCloseTo(2.5);
  expect(profileDistance(profile, profile.samples[i].seconds - 1).holding).toBe(
    true,
  );
});

test("serves decodable city vector tiles, inventory, and downtown place search", async ({
  request,
}) => {
  const catalog = await request.get("/api/map/city");
  expect(catalog.ok()).toBe(true);
  expect(catalog.headers()["cache-control"]).toBe("private, max-age=300");
  const data = await catalog.json();
  expect(
    Object.values(data.counts).reduce<number>((sum, n) => sum + Number(n), 0),
  ).toBeGreaterThan(100000);
  const tile = await request.get("/api/map/city/tiles/16/17523/24260");
  expect(tile.ok()).toBe(true);
  // A vector tile starts with a length-delimited layer (protobuf field 3).
  expect((await tile.body())[0]).toBe(0x1a);
  const result = await request.get("/api/map/city?q=zingerman");
  expect(result.headers()["cache-control"]).toBe("private, no-store");
  const invalid = await request.get("/api/map/city?q=x");
  expect(invalid.status()).toBe(400);
  expect(invalid.headers()["cache-control"]).toBe("private, no-store");
  expect(
    (await result.json()).features.some(
      (f: { properties: { name: string } }) =>
        f.properties.name === "Zingerman's Deli",
    ),
  ).toBe(true);
});

test("lists the current archive sources and serves contributor credits", async ({
  page,
  request,
}) => {
  await page.goto("/map");
  await page.getByText("Map data sources", { exact: true }).click();
  await expect(
    page.getByRole("link", {
      name: "US EPA Facility Registry Service",
      exact: true,
    }),
  ).toBeVisible();
  const manifest = await (await request.get("/api/map/city")).json();
  await expect(
    page.getByRole("link", {
      name: "FEMA National Flood Hazard Layer",
      exact: true,
    }),
  ).toHaveCount(manifest.sources.includes("fema_nfhl") ? 1 : 0);
  const credits = await request.get("/map-licenses/credits.html");
  expect(credits.ok()).toBe(true);
  expect(await credits.text()).toContain("Foursquare-NOTICE.txt");
});

test("game circle includes its boundary in every direction and ignores heading", () => {
  for (const heading of [0, 90, 180, 270])
    for (const sign of [-1, 1]) {
      const objects = [19, 20, 21].map((m) => ({
        ...item(String(m), 0, 0),
        at: [
          origin[0],
          origin[1] + (((sign * m) / 6371000) * 180) / Math.PI,
        ] as Coord,
      }));
      expect(
        sense(sensorIndex(objects), origin, heading, 0, "circle").map(
          (h) => h.id,
        ),
      ).toEqual(["19", "20"]);
    }
});
