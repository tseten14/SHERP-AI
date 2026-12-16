import { expect, test, type Page } from "@playwright/test";
import type { GeoJSONSource, Map as CityMap } from "maplibre-gl";

test.use({
  launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  reducedMotion: "reduce",
});

declare global {
  interface Window {
    exploreMap: CityMap;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener("map-drive-benchmark", (event) => {
      window.exploreMap = (event as CustomEvent).detail.map;
    });
  });
  // Exercise the local data and camera without depending on remote tiles.
  await page.route("https://tiles.openfreemap.org/planet", (route) =>
    route.fulfill({
      json: {
        tilejson: "3.0.0",
        tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf"],
      },
    }),
  );
  await page.route("https://tiles.openfreemap.org/test/**", (route) =>
    route.fulfill({ body: "", contentType: "application/x-protobuf" }),
  );
  await page.route("https://tiles.openfreemap.org/fonts/**", (route) =>
    route.fulfill({ body: "", contentType: "application/x-protobuf" }),
  );
  await page.goto("/map");
  await expect(page.getByRole("button", { name: "Save view" })).toBeEnabled({
    timeout: 15000,
  });
});

const union = [-83.74079, 42.27506];
const stadium = [-83.7492, 42.2657];

test("Explore skips hover queries during a camera move and resumes them when stationary", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const map = window.exploreMap;
    const query = map.queryRenderedFeatures;
    let calls = 0;
    map.queryRenderedFeatures = function (...args: Parameters<typeof query>) {
      calls++;
      return query.apply(this, args);
    };
    const at = map.getCenter();
    const point = map.project(at);
    const done = new Promise<void>((resolve) => map.once("moveend", () => resolve()));
    try {
      map.easeTo({ center: [at.lng + 0.002, at.lat], duration: 300, essential: true });
      const moving = map.isMoving();
      map.fire("mousemove", { point, lngLat: at });
      const whileMoving = calls;
      await done;
      map.fire("mousemove", { point, lngLat: at });
      return { moving, whileMoving, whenStopped: calls - whileMoving };
    } finally {
      map.queryRenderedFeatures = query;
    }
  });
  expect(result).toEqual({ moving: true, whileMoving: 0, whenStopped: 1 });
});

test("Explore resolves a detailed city icon on demand", async ({ page }) => {
  const icon = "city-icon-utilities";
  expect(await page.evaluate((id) => window.exploreMap.hasImage(id), icon)).toBe(false);
  await page.evaluate((id) => {
    const map = window.exploreMap;
    map.addSource("icon-check", {
      type: "geojson",
      data: {
        type: "Feature",
        geometry: { type: "Point", coordinates: map.getCenter().toArray() },
        properties: {},
      },
    });
    map.addLayer({
      id: "icon-check",
      type: "symbol",
      source: "icon-check",
      layout: { "icon-image": id, "icon-allow-overlap": true },
    });
  }, icon);
  await expect.poll(() => page.evaluate((id) => window.exploreMap.hasImage(id), icon)).toBe(true);
});

async function openTrip(page: Page) {
  const panel = page.locator(".directions");
  await panel.getByText("Navigation", { exact: true }).click();
  await panel.getByLabel("Starting point").fill("Union");
  await panel.getByRole("button", { name: "Michigan Union" }).click();
  await panel.getByLabel("Destination", { exact: true }).fill("Stadium");
  await panel.getByRole("button", { name: "Michigan Stadium" }).click();
  return panel;
}

function trip(name: string, minutes: number, via: number[]) {
  return {
    points: [union, via, stadium],
    offsets: [0, 700, 1500],
    seconds: 60 * minutes,
    km: 1.5,
    turns: [
      {
        begin_shape_index: 0,
        instruction: "Follow " + name,
        street_names: [name],
        time: 60 * minutes,
      },
    ],
  };
}

async function mappedRoutes(page: Page) {
  return page.evaluate(async () => {
    const map = window.exploreMap;
    const source = map.getSource<GeoJSONSource>("directions");
    if (!source) return null;
    const data = await source.getData();
    if (data.type !== "FeatureCollection") return null;
    return {
      points: data.features.flatMap((f) =>
        f.geometry.type === "Point" ? [f.geometry.coordinates] : [],
      ),
      lines: data.features.flatMap((f) =>
        f.geometry.type === "LineString"
          ? [
              {
                selected: f.properties?.selected,
                via: f.geometry.coordinates[1],
              },
            ]
          : [],
      ),
    };
  });
}

test("Navigation shows all mode times and keeps route choices and map lines in sync", async ({
  page,
}) => {
  const main = trip("Main Street", 6, [-83.749, 42.271]);
  const state = trip("State Street", 4, [-83.741, 42.27]);
  const truck = trip("Division Street", 8, [-83.744, 42.272]);
  const walk = trip("Thompson Street", 21, [-83.743, 42.271]);
  const cycle = trip("Hoover Avenue", 10, [-83.742, 42.268]);
  const calls: string[] = [];
  await page.route("**/api/map/route?*", (request) => {
    const query = new URL(request.request().url()).searchParams;
    const mode = query.get("mode");
    const vehicle = query.get("vehicle") ?? undefined;
    calls.push(vehicle ?? mode!);
    const routes =
      mode === "pedestrian"
        ? [walk]
        : mode === "bicycle"
          ? [cycle]
          : vehicle === "truck"
            ? [truck]
            : [main, state];
    return request.fulfill({ json: { vehicle, routes } });
  });
  const panel = await openTrip(page);
  const modes = panel.locator(".direction-modes");
  const options = panel.locator(".direction-options").getByRole("button");
  await expect(modes.getByRole("button")).toHaveText([
    /Car\s*4 min/,
    /Truck\s*8 min/,
    /Walk\s*21 min/,
    /Cycle\s*10 min/,
  ]);
  await expect(options).toHaveText([/State Street.*Fastest/, /Main Street/]);
  await page.getByRole("button", { name: /^Route 2, 6 min/ }).click();
  await expect(options.last()).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Route 1, 4 min/ }).click();
  await expect
    .poll(() => mappedRoutes(page))
    .toEqual({
      points: [union, stadium],
      lines: [
        { selected: true, via: state.points[1] },
        { selected: false, via: main.points[1] },
      ],
    });
  await options.filter({ hasText: "Main Street" }).click();
  await expect(options.last()).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() => mappedRoutes(page))
    .toMatchObject({
      lines: [
        { selected: false, via: state.points[1] },
        { selected: true, via: main.points[1] },
      ],
    });
  await panel.getByText("Step-by-step directions").click();
  await expect(panel.getByRole("listitem")).toHaveText("Follow Main Street");
  for (const [name, choice] of [
    ["Truck", truck],
    ["Walk", walk],
    ["Cycle", cycle],
  ] as const) {
    await modes.getByRole("button", { name: new RegExp(name) }).click();
    await expect(options).toHaveCount(1);
    await expect(options).toContainText(choice.turns[0].street_names[0]);
    await expect
      .poll(() => mappedRoutes(page))
      .toMatchObject({
        lines: [{ selected: true, via: choice.points[1] }],
      });
  }
  await modes.getByRole("button", { name: /Car/ }).click();
  await expect(options.last()).toHaveAttribute("aria-pressed", "true");
  await expect(options.last()).toContainText("Main Street");
  expect(calls.sort()).toEqual(["bicycle", "car", "pedestrian", "truck"]);
  await panel.getByRole("button", { name: "Clear route" }).click();
  await expect(panel.getByLabel("Starting point")).toHaveValue("");
  await expect(panel.getByLabel("Destination", { exact: true })).toHaveValue(
    "",
  );
  await expect(options).toHaveCount(0);
  await expect.poll(() => mappedRoutes(page)).toBeNull();
});

test("Navigation cancels unfinished comparisons and resumes only missing modes", async ({
  page,
}) => {
  const beta = trip("Beta Street", 4, [-83.742, 42.271]);
  const alpha = trip("Alpha Street", 4, [-83.744, 42.271]);
  // Hold the first truck lookup until the app cancels it. A late response
  // must not replace the result of the second lookup.
  await page.evaluate(() => {
    const original = window.fetch;
    let held = false;
    window.fetch = async (input, options) => {
      if (!held && String(input).includes("vehicle=truck")) {
        held = true;
        const signal = options!.signal!;
        document.body.dataset.truck = "waiting";
        await new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
        document.body.dataset.truck = "cancelled";
        return Response.json({ error: "Outdated route" }, { status: 422 });
      }
      return original(input, options);
    };
  });
  const calls: string[] = [];
  await page.route("**/api/map/route?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    calls.push(query.get("vehicle") ?? query.get("mode")!);
    return route.fulfill({ json: { routes: [alpha, beta] } });
  });
  const panel = await openTrip(page);
  const menu = panel.locator(":scope > summary");
  const estimates = panel.locator(".direction-modes span");
  await expect(estimates).toHaveText(["4 min", "…", "4 min", "4 min"]);
  await expect(panel.getByText(/Tied fastest/)).toHaveCount(2);
  await menu.click();
  await expect(page.locator("body")).toHaveAttribute("data-truck", "cancelled");
  await menu.click();
  await expect(estimates).toHaveText(Array(4).fill("4 min"));
  expect(calls.sort()).toEqual(["bicycle", "car", "pedestrian", "truck"]);
});

test("Navigation isolates a provider error, retries only that mode and reverses endpoints", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("**/api/map/route?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const vehicle = query.get("vehicle") ?? undefined;
    const profile = vehicle ?? query.get("mode")!;
    const fail = profile === "truck" && !calls.includes("truck");
    calls.push(profile);
    if (fail)
      return route.fulfill({
        status: 422,
        json: { error: "No mapped truck route" },
      });
    const reverse =
      query.get("from") === stadium.join(",") &&
      query.get("to") === union.join(",");
    const result = trip(
      reverse ? "Hoover Avenue" : "State Street",
      reverse ? 9 : 7,
      [-83.741, 42.27],
    );
    if (reverse) result.points.reverse();
    return route.fulfill({ json: { vehicle, routes: [result] } });
  });
  const panel = await openTrip(page);
  const modes = panel.locator(".direction-modes");
  const choices = panel.locator(".direction-options");
  await expect(choices).toContainText("State Street");
  await modes.getByRole("button", { name: /Truck/ }).click();
  await expect(panel.getByText("No mapped truck route")).toBeVisible();
  await expect(choices).toHaveCount(0);
  await expect
    .poll(() => mappedRoutes(page))
    .toEqual({ points: [union, stadium], lines: [] });
  await panel.getByRole("button", { name: "Retry truck routes" }).click();
  await expect(choices).toContainText("State Street");
  await expect(modes.getByRole("button")).toHaveText([
    /7 min/,
    /7 min/,
    /7 min/,
    /7 min/,
  ]);
  expect(calls.sort()).toEqual([
    "bicycle",
    "car",
    "pedestrian",
    "truck",
    "truck",
  ]);
  await panel
    .getByRole("button", { name: "Swap start and destination" })
    .click();
  await expect(panel.getByLabel("Starting point")).toHaveValue(
    "Michigan Stadium",
  );
  await expect(choices).toContainText("Hoover Avenue");
  await expect(modes.getByRole("button")).toHaveText([
    /9 min/,
    /9 min/,
    /9 min/,
    /9 min/,
  ]);
  await expect
    .poll(() => mappedRoutes(page))
    .toMatchObject({ points: [stadium, union] });
});

test("Navigation lets phone users drop pins and cancel, close or reopen a trip", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Map tools", exact: true }).click();
  const panel = page.locator(".directions");
  const menu = panel.locator(":scope > summary");
  await expect(page.locator(".campus-shortcuts + .directions")).toHaveCount(1);
  await menu.click();
  const start = panel.getByRole("button", { name: "Pick start on map" });
  const end = panel.getByRole("button", { name: "Pick destination on map" });
  const canvas = page.locator(".nav-map canvas.maplibregl-canvas");
  let requests = 0;
  await page.route("**/api/map/route?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const from = query.get("from")!.split(",").map(Number);
    const to = query.get("to")!.split(",").map(Number);
    const result = trip("North University Avenue", 3, [from[0], to[1]]);
    result.points = [from, result.points[1], to];
    requests++;
    return route.fulfill({ json: { routes: [result] } });
  });
  await start.click();
  await page.keyboard.press("Escape");
  await expect(start).toHaveAttribute("aria-pressed", "false");
  await start.click();
  await canvas.click({ position: { x: 75, y: 190 } });
  await expect(panel.getByLabel("Starting point")).toHaveValue(/42\./);
  await end.click();
  await canvas.click({ position: { x: 75, y: 190 } });
  await expect(
    panel.getByText("Choose a different destination."),
  ).toBeVisible();
  expect(requests).toBe(0);
  await end.click();
  await canvas.click({ position: { x: 283, y: 260 } });
  await expect(panel.locator(".direction-options")).toContainText(
    "North University Avenue",
  );
  await expect(page.locator(".direction-time")).toBeInViewport();
  await expect.poll(() => requests).toBe(4);
  await menu.click();
  await expect.poll(() => mappedRoutes(page)).toBeNull();
  await expect(page.locator(".direction-time")).toHaveCount(0);
  await menu.click();
  await expect(page.locator(".direction-time")).toBeVisible();
  expect(requests).toBe(4);
});

test("Explore keeps the camera and building layers in sync across tilt, rotation and plan view", async ({
  page,
}) => {
  test.setTimeout(60000);
  const mapState = () =>
    page.evaluate(() => {
      const map = window.exploreMap;
      return {
        pitch: Math.round(map.getPitch()),
        rotation: Math.round(map.getBearing()),
        zoom: map.getZoom(),
        models: !!map.getLayer("city-meshes"),
        wings: map.getLayoutProperty("wings", "visibility"),
        blocks: map.getLayoutProperty("city-buildings", "visibility"),
        flat: map.getLayoutProperty("city-building-footprints", "visibility"),
      };
    });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const start = await mapState();
  await button("Switch to 3D").click();
  await expect.poll(mapState, { timeout: 20000 }).toMatchObject({
    pitch: 60,
    models: true,
    wings: "visible",
    blocks: "visible",
    flat: "none",
  });
  await page.getByRole("slider", { name: "Tilt map" }).press("ArrowLeft");
  await expect.poll(mapState).toMatchObject({ pitch: 59 });
  const before = await mapState();
  await button("Rotate right").click();
  await expect.poll(mapState).toMatchObject({ rotation: before.rotation + 30 });
  await page.getByText("City layers", { exact: true }).click();
  await page.getByRole("slider", { name: "Building opacity" }).press("Home");
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.exploreMap.getPaintProperty("wings", "fill-extrusion-opacity"),
      ),
    )
    .toBe(0);
  await button("Switch to 2D").click();
  await expect.poll(mapState).toMatchObject({
    pitch: 0,
    rotation: 0,
    zoom: start.zoom,
    models: false,
    flat: "visible",
    blocks: "none",
    wings: "none",
  });
});

test("local campus search pins a building and mobile controls stay clear of credits", async ({
  page,
}) => {
  await page.waitForFunction(
    () => window.exploreMap.querySourceFeatures("campus").length > 0,
  );
  await page.route("**/api/map/city?q=*", (route) => route.abort());
  await page.route("https://photon.komoot.io/**", (route) => route.abort());
  await page.getByLabel("Find a place").fill("Hatcher");
  await page.getByRole("button", { name: "Hatcher Graduate Library" }).click();
  await expect(page.locator(".explore-pin")).toBeVisible();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.locator(".explore-pin")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  const panel = page.locator("#map-inspector");
  const credits = page.locator(".maplibregl-ctrl-attrib");
  const bounds = (await panel.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(
    (await credits.boundingBox())!.y,
  );
  await page.getByRole("button", { name: "Map tools", exact: true }).click();
  await expect(page.getByText("City layers", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hide panel" }).click();
  await page.getByRole("button", { name: "Show panel" }).click();
  await expect(panel).toBeVisible();
});
