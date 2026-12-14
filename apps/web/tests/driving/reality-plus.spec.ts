import { chooseSceneRadius } from "../fixtures/scene-radius";
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import bridgeSurvey from "../../src/features/realworld/bridge-surveys.json";
import { bridgeDeck } from "../../src/features/realworld/bridge-decks";
import { daylight } from "../../src/features/realworld/environment";
import { skylineGeometry } from "../../src/features/realworld/skyline";
import { curbSections, pavedJunctions } from "../../src/features/realworld/street-junctions";
import { placeSigns } from "../../src/features/realworld/place-signs";
import type { Collider, Road } from "../../src/features/realworld/geometry";
import type { ScenePlace } from "../../src/features/realworld/places";
import { campus, frame, type XY } from "../../src/features/realworld/geo";

const road = (points: XY[], extras: Partial<Road> = {}): Road => ({
  kind: "residential",
  drive: true,
  width: 7,
  points,
  ...extras,
});
const building: Collider = {
  sourceId: "osm/way/123",
  rings: [
    [
      [-6, -4],
      [6, -4],
      [6, 4],
      [-6, 4],
    ],
  ],
  bottom: -5,
  top: 10,
};
const place = (
  name: string,
  kind: ScenePlace["kind"],
  x = 0,
  z = 0,
): ScenePlace => ({
  name,
  kind,
  x,
  z,
  id: name,
  recordId: kind === "building" ? building.sourceId : name,
  at: campus,
  category: "",
  address: "",
  source: "osm",
  rank: 0,
  height: 4,
});

test("local solar time casts a south-facing summer noon sun in Ann Arbor and reverses in the southern hemisphere", () => {
  const summer = daylight(12, 42.28, 172),
    winter = daylight(12, 42.28, 355);
  expect((Math.asin(summer.direction.y) * 180) / Math.PI).toBeCloseTo(71.17, 0);
  expect((Math.asin(winter.direction.y) * 180) / Math.PI).toBeCloseTo(24.29, 0);
  expect(summer.direction.z).toBeGreaterThan(0);
  expect(daylight(12, -35, 355).direction.z).toBeLessThan(0);
  expect(daylight(0, 78, 172).illumination).toBeGreaterThan(0);
  expect(daylight(12, 78, 355).illumination).toBe(0);
  expect(daylight(6, 0, 79).direction.x).toBeGreaterThan(0.99);
});

test("only same-level connected paved junctions receive a surface patch", () => {
  const a = road([
    [-10, 0],
    [0, 0],
    [10, 0],
  ]);
  const branch = road([
    [0, 0],
    [3, 10],
  ]);
  const openings = new Map();
  expect(pavedJunctions([a, branch], openings)).toHaveLength(1);
  const [west, east] = curbSections(a.points, openings.get(a));
  expect(west.at(-1)![0]).toBeLessThan(-3);
  expect(east[0][0]).toBeGreaterThan(3);
  expect(pavedJunctions([a, { ...branch, layer: 1 }])).toHaveLength(0);
  expect(pavedJunctions([a, { ...branch, bridge: true }])).toHaveLength(0);
  expect(pavedJunctions([a, { ...branch, surface: "unpaved" }])).toHaveLength(
    0,
  );
  expect(
    pavedJunctions([
      a,
      road([
        [0, -10],
        [0, 10],
      ]),
    ]),
  ).toHaveLength(0);
});

test("facade signs respect identifiers, holes, overlapping properties and multi-tenant ambiguity", () => {
  const roads = [
      road([
        [-8, 12],
        [8, 12],
      ]),
    ],
    shop = place("Fixture shop", "shop");
  const make = (places: ScenePlace[], buildings = [building]) =>
    placeSigns(places, buildings, roads, () => 0);
  const [sign] = make([shop]);
  expect(sign.name).toBe(shop.name);
  expect(sign.at[1]).toBeCloseTo(4.1);
  expect(make([shop, place("Second tenant", "food")])).toHaveLength(0);
  expect(make([place("Outside", "shop", 9, 0)])).toHaveLength(0);
  expect(
    make([shop], [building, { ...building, sourceId: "overlap" }]),
  ).toHaveLength(0);
  expect(
    make(
      [shop],
      [
        {
          ...building,
          rings: [
            ...building.rings,
            [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ],
          ],
        },
      ],
    ),
  ).toHaveLength(0);
  expect(make([place("Mapped building", "building"), shop])[0].name).toBe(
    "Mapped building",
  );
});

test("the compiled skyline has one owner per observed ID and roof triangles leave courtyards open", () => {
  const dir = resolve(process.cwd(), "public/realworld/skyline-v1");
  const manifest = JSON.parse(
    readFileSync(resolve(dir, "manifest.json"), "utf8"),
  );
  const ids = new Set<string>();
  let courtyards = 0;
  for (const filename of Object.values(manifest.tiles) as string[]) {
    const rows = JSON.parse(
      readFileSync(resolve(dir, filename), "utf8"),
    ) as Parameters<typeof skylineGeometry>[0];
    for (const [id, base, height, , ...parts] of rows) {
      expect(ids.has(id)).toBe(false);
      ids.add(id);
      expect(height).toBeGreaterThanOrEqual(base);
      for (const [points, rings, triangles] of parts) {
        if (rings.length < 2) continue;
        courtyards++;
        const cross = (a: number, b: number) =>
          points[a * 2] * points[b * 2 + 1] - points[a * 2 + 1] * points[b * 2];
        const area = rings.reduce(
          (acc, r, i) =>
            acc +
            (i ? -1 : 1) *
              Math.abs(
                r.reduce((s, n, j) => s + cross(n, r[(j + 1) % r.length]), 0),
              ),
          0,
        );
        let roofArea = 0;
        for (let j = 0; j < triangles.length; j += 3) {
          const [a, b, c] = triangles.slice(j, j + 3);
          roofArea += Math.abs(cross(a, b) + cross(b, c) + cross(c, a));
        }
        expect(Math.abs(roofArea - area)).toBeLessThan(
          Math.max(1, area * 0.0005),
        );
      }
    }
  }
  expect(ids.size).toBe(
    Object.values(manifest.heightBasisCounts).reduce<number>(
      (a, b) => a + Number(b),
      0,
    ),
  );
  expect(courtyards).toBeGreaterThan(0);
  const origin = frame(campus).toGeo(501, 0);
  const row: Parameters<typeof skylineGeometry>[0][number] = [
    "one",
    0,
    12,
    "tag",
    [[0, 0, 360, 0, 0, 360], [[0, 1, 2]], [0, 1, 2]],
  ];
  const region = {
    center: campus,
    radius: 100,
    activeIds: new Set<string>(),
    ground: () => 7,
  };
  const mesh = skylineGeometry([row], origin, 1e7, region)!;
  expect(mesh.attributes.position.getX(0)).toBeCloseTo(501, 3);
  expect(mesh.attributes.position.getY(0)).toBe(19);
  expect(
    skylineGeometry([row], origin, 1e7, {
      ...region,
      activeIds: new Set(["one"]),
    }),
  ).toBeUndefined();
  mesh.dispose();
});

test("USGS deck returns share the fixed local terrain reference and abstain for an unrelated road", () => {
  const data = bridgeSurvey.profiles["osm/way/9257823"];
  const local = frame([-83.72562, 42.2871]);
  const ground = () => 0;
  const road = data.points.map(([lon, lat]) => local.toLocal([lon, lat]));
  const deck = bridgeDeck("osm/way/9257823", local.toLocal, ground, 500, road);
  expect(deck).toBeDefined();
  expect(deck!(road[0])).toBe(0);
  expect(
    bridgeDeck("osm/way/invalid", local.toLocal, ground, 500, road),
  ).toBeUndefined();
  expect(
    bridgeDeck("osm/way/9257823", local.toLocal, ground, 500, [[500, 500]]),
  ).toBeUndefined();
  expect(
    bridgeDeck("osm/way/9257823", local.toLocal, ground, 3, road),
  ).toBeUndefined();
});

test("federal terrain tiles decode bilinearly across internal boundaries", async () => {
  const { regionalSample } =
    await import("../../src/features/realworld/regional-elevation");
  const folder = resolve(process.cwd(), "public/realworld/elevation-v1");
  const m = JSON.parse(readFileSync(resolve(folder, "manifest.json"), "utf8"));
  const h = new Map<string, Buffer>();
  for (const [id, f] of Object.entries(m.tiles))
    h.set(id, readFileSync(resolve(folder, f as string)));
  const read = (x: number, y: number) =>
    h
      .get(Math.floor(x / 256) + "-" + Math.floor(y / 256))!
      .readInt16LE(((y % 256) * 256 + (x % 256)) * 2) / 10;
  const lon = m.bounds[0] + ((m.bounds[2] - m.bounds[0]) * 256) / 1024,
    lat = m.bounds[3] - ((m.bounds[3] - m.bounds[1]) * 256) / 1024;
  expect(regionalSample(lon, lat, read)).toBeCloseTo(
    (read(255, 255) + read(256, 255) + read(255, 256) + read(256, 256)) / 4,
    5,
  );
  expect(regionalSample(...campus, read)).toBeGreaterThan(240);
});

test("local ellipsoid frames keep a two-kilometre high-latitude traverse within a millimetre of the geodesic", () => {
  // pyproj.Geod(ellps="WGS84").fwd(-83.74,70,45,sqrt(2)*2000)
  const north = frame([-83.74, 70]);
  const supplied: [number, number] = [-83.68758051026789, 70.0179195225099];
  const [x, z] = north.toLocal(supplied);
  expect(Math.hypot(x - 2000, z + 2000)).toBeLessThan(0.001);
  for (const c of [
    [179.995, 42],
    [-179.995, -70],
    [15, 84],
  ] as [number, number][]) {
    const f = frame(c);
    const at = f.toGeo(1800, 1300);
    expect(
      Math.hypot(f.toLocal(at)[0] - 1800, f.toLocal(at)[1] - 1300),
    ).toBeLessThan(0.00001);
  }
});

test("the default drive mounts each player model and recovers a failed optional asset within the same world", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 960, height: 660 });
  let failSemi = false;
  await page.route("**/mobility/semi/model.gltf", (route) =>
    failSemi
      ? route.fulfill({ status: 503, body: "unavailable" })
      : route.continue(),
  );
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 250);
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 45_000 });
  const handle = await canvas.elementHandle();
  const center = await canvas.getAttribute("data-scene-center");
  const choice = page.getByRole("combobox", { name: "Player vehicle" });
  const ids = await choice
    .locator("option")
    .evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLOptionElement).value),
    );
  expect(ids).toEqual(["car", "truck"]);
  // Player models and asset recovery use the same loader across profiles.
  await page
    .getByRole("combobox", { name: "Rendering profile" })
    .selectOption("Low");
  const wantSemi = page.waitForResponse(
    (r) => r.url().endsWith("/mobility/semi/model.gltf") && r.status() === 503,
  );
  failSemi = true;
  await choice.selectOption("truck");
  await wantSemi;
  await expect(canvas).toHaveAttribute("data-player-asset", "fallback");
  failSemi = false;
  const models: Record<string, string> = { car: "sedan", truck: "semi" };
  for (const id of ["car", "truck"]) {
    await choice.selectOption(id);
    await expect(canvas).toHaveAttribute("data-player-model", models[id]);
    await expect(canvas).toHaveAttribute("data-player-asset", "ready", {
      timeout: 10_000,
    });
    await expect(page.locator(".rw-world")).toHaveAttribute(
      "data-scene-center",
      center!,
      { timeout: 30000 },
    );
  }
  expect(await canvas.evaluate((el, original) => el === original, handle)).toBe(
    true,
  );
  const sound = page.getByRole("checkbox", { name: "Vehicle audio" });
  await sound.check();
  await expect(sound).toBeChecked();
  await sound.uncheck();
  await page.getByText("Data & performance", { exact: true }).click();
  const layer = page.getByRole("combobox", { name: "Spatial validation" });
  for (const option of [
    "Building collision outlines",
    "Road centerlines",
    "Terrain grid",
    "Off",
  ]) {
    await layer.selectOption(option);
    await expect(layer).toHaveValue(option);
  }
  await expect(page.locator(".rw-shell [role=alert]")).toHaveCount(0);
});

test("an unavailable regional terrain package falls back while the simulation stays drivable", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.route("**/realworld/elevation-v1/**", (route) => route.abort());
  await page.goto("/maps/realworld-simulation");
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 45_000 });
  await page.getByText("Data & performance", { exact: true }).click();
  await expect(page.locator(".rw-credits")).toContainText(
    /Terrain Tiles elevation|Flat ground fallback/,
  );
  await expect(page.getByRole("combobox", { name: "Player vehicle" })).toBeEnabled();
  await expect(canvas).toHaveAttribute("data-player-model", "sedan");
});
