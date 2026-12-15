import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import {
  filterRecords,
  initialFilters,
} from "../../src/features/real-estate/filters";

import {
  contains,
  makeSite,
  siteParts,
  walkable,
} from "../../src/features/real-estate/site-plan";
import {
  apartmentInterior,
  apartmentPlans,
  toBuilding,
} from "../../src/features/real-estate/apartment";
import { frame } from "../../src/features/realworld/geo";
import { selectModel } from "../../src/features/real-estate/visualization";
import type { Detail } from "../../src/features/real-estate/model";

const bbox = "-83.754,42.274,-83.735,42.29";
const testImage = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWPwLMnAihioJwEAJC0koZ4XzRYAAAAASUVORK5CYII=",
  "base64",
);

test("authoritative contract joins city addresses, parcels and verified heights without leaking source fields", async ({
  request,
}) => {
  const records = await request.get(
    `/api/real-estate/properties?bounds=${bbox}`,
  );
  expect(records.status()).toBe(200);
  const payload = await records.json();
  expect(payload.records).toHaveLength(3);
  expect(payload.records[0]).toMatchObject({
    id: "a-101",
    address: "111 QA ARBOR ST",
    parcelId: "090920315003",
    category: "Single-family",
    year: 1933,
    lotSqft: 8712,
    listing: { price: 420000 },
  });
  expect(payload.records[1].listing).toBeNull();
  expect(payload.records[2]).toMatchObject({
    id: "p-103",
    category: "Vacant land",
    address: null,
  });
  expect(JSON.stringify(payload)).not.toContain("QA_PRIVATE_FIELD");
  const detail = await (
    await request.get("/api/real-estate/properties?id=a-101")
  ).json();
  expect(detail).toMatchObject({
    parcel: { geometry: { type: "Polygon" } },
    buildings: [{ properties: { height: 9.1 } }],
    zoning: ["QA-R1"],
    flood: "intersects",
  });
  expect(detail.media.videos).toEqual([]);
  expect(detail.media.photos).toHaveLength(1);
  expect(detail.media.photos[0].kind).toBe("concept");
  const buildings = await (
    await request.get(`/api/real-estate/layer?layer=buildings&bounds=${bbox}`)
  ).json();
  expect(
    buildings.data.features.map(
      (feature: { properties: { height: number | null } }) =>
        feature.properties.height,
    ),
  ).toEqual([9.1, null]);
  expect(buildings.source.retrievedAt).toBe("2026-12-03");
  const search = await (
    await request.get("/api/real-estate/properties?q=Cedar+House")
  ).json();
  expect(search.records[0]).toMatchObject({
    id: "b-201",
    name: "QA Cedar House",
  });
  const filters = filterRecords(
    payload.records,
    {
      ...initialFilters,
      minPrice: "300000",
      bedrooms: "3",
      category: "Single-family",
    },
    true,
  );
  expect(filters.map((p) => p.id)).toEqual(["a-101"]);
  const history = await (
    await request.get("/api/real-estate/history?ids=a-101,a-102")
  ).json();
  expect(history).toMatchObject({
    connected: true,
    samples: 2,
    months: [
      { month: "2026-03", sales: 1, median: 380000 },
      { month: "2026-05", sales: 1, median: 400000 },
    ],
    sources: [{ retrievedAt: "2026-12-03" }],
  });
  expect(JSON.stringify(history)).not.toContain("qa-sale");
});

test("real estate APIs require authentication and validate identifiers, bounds, origin and payload", async ({
  request,
  playwright,
}) => {
  const guest = await playwright.request.newContext({
    baseURL: new URL((await request.get("/api/real-estate/properties")).url())
      .origin,
    storageState: { cookies: [], origins: [] },
  });
  expect((await guest.get("/api/real-estate/properties")).status()).toBe(401);
  expect(
    (await guest.post("/api/real-estate/enquiries", { data: {} })).status(),
  ).toBe(401);
  expect((await guest.get("/api/real-estate/history?ids=a-101")).status()).toBe(
    401,
  );
  expect((await guest.get("/api/real-estate/visualizations")).status()).toBe(
    401,
  );
  await guest.dispose();
  for (const url of [
    "/api/real-estate/properties?id=1%27",
    "/api/real-estate/history?ids=invalid",
    "/api/real-estate/properties?q=%3Cscript%3E",
    "/api/real-estate/properties?q=%25_",
    "/api/real-estate/layer?layer=__proto__&bounds=" + bbox,
    "/api/real-estate/layer?layer=buildings&bounds=-180,-90,180,90",
  ]) {
    expect((await request.get(url)).status()).toBe(400);
  }
  expect(
    (
      await request.post("/api/real-estate/enquiries", {
        headers: { Origin: "https://example.invalid" },
        data: {},
      })
    ).status(),
  ).toBe(403);
  const origin = new URL(
    (await request.get("/api/real-estate/properties")).url(),
  ).origin;
  expect(
    (
      await request.post("/api/real-estate/enquiries", {
        headers: { Origin: origin },
        data: { propertyId: "a-101", name: "q" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/real-estate/enquiries", {
        headers: { Origin: origin },
        data: { message: "A".repeat(9000) },
      })
    ).status(),
  ).toBe(400);
});

test("enquiry persistence limits a signed-in account to five accepted requests per hour", async ({
  request,
  playwright,
}) => {
  const baseURL = new URL(
    (await request.get("/api/real-estate/properties")).url(),
  ).origin;
  const client = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { Origin: baseURL },
  });
  try {
    const username = `estate_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
    const password = randomUUID();
    const signup = await client.post("/api/signup", {
      form: { username, password, confirm: password },
      maxRedirects: 0,
    });
    expect(signup.status()).toBe(303);
    expect(new URL(signup.headers().location).pathname).toBe("/");

    const data = {
      propertyId: "a-101",
      name: "QA Visitor",
      email: "qa@example.com",
      message: "Please send the authorized listing information.",
      consent: true,
    };
    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        client.post("/api/real-estate/enquiries", { data }),
      ),
    );
    expect(responses.map((r) => r.status()).sort()).toEqual([
      201, 201, 201, 201, 201, 429,
    ]);
    const body = await responses.find((r) => r.status() === 201)!.json();
    expect(Object.keys(body)).toEqual(["id"]);
  } finally {
    await client.dispose();
  }
});

test("workspace supports discovery, 3D, parcels, favorites and comparison", async ({
  page,
}) => {
  test.setTimeout(75_000);
  const mapErrors: string[] = [];
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /layers\.re-|WebGL|shader/i.test(message.text())
    )
      mapErrors.push(message.text());
  });
  // The synthetic property record supplies the house. The surrounding archive
  // is covered separately and can be large enough to delay the renderer.
  await page.route("**/api/realworld/world?*", (route) =>
    route.fulfill({ json: { features: [] } }),
  );
  await page.goto("/map");
  await page.getByText("Workspaces", { exact: true }).click();
  await page.getByRole("link", { name: "Real Estate", exact: true }).click();
  await expect(page).toHaveURL(/real-estate$/);
  await expect(page.locator(".re-map-canvas")).toHaveAttribute(
    "data-map-ready",
    "true",
    { timeout: 30_000 },
  );
  const input = page.getByRole("searchbox", {
    name: "Address or property name",
  });
  await input.fill("QA Arbor");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const record = page
    .locator(".re-open-record")
    .filter({ hasText: "111 QA ARBOR ST" });
  await expect(record).toBeVisible();
  const map = page.getByRole("group", { name: "Map mode" });
  await map.getByRole("button", { name: "2D", exact: true }).click();
  await expect(
    map.getByRole("button", { name: "2D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const canvas = page.locator(".re-map-canvas .maplibregl-canvas");
  const area = await canvas.boundingBox();
  expect(area).not.toBeNull();
  const frameBox = await page.locator(".re-map-wrap").boundingBox();
  expect(area!.height).toBeCloseTo(frameBox!.height, 0);
  // The first fixture address is 0.0001 degrees west of the fixed center.
  const target = { x: area!.width / 2 - 6, y: area!.height / 2 };
  await expect(async () => {
    await canvas.hover({ position: { ...target, y: target.y + 1 } });
    await canvas.hover({ position: target });
    await expect(page.locator(".re-map-tip")).toContainText("111 QA ARBOR ST", {
      timeout: 400,
    });
  }).toPass({ timeout: 15_000 });
  await expect(page.locator(".re-map-tip")).toContainText(
    "Single-family · $420,000 · active",
  );
  await canvas.click({ position: target });
  await expect(
    page.getByRole("region", { name: "Selected property" }),
  ).toContainText("111 QA ARBOR ST");
  await page
    .getByRole("button", { name: "Close property details", exact: true })
    .click();
  const aerial = page.waitForResponse((response) =>
    response.url().endsWith("/realworld/ann-arbor-naip-2024.webp"),
  );
  await map.getByRole("button", { name: "Aerial" }).click();
  expect((await aerial).ok()).toBe(true);
  await expect(
    page.getByText("USDA NAIP · Ann Arbor 2024", { exact: true }),
  ).toBeVisible();
  await map.getByRole("button", { name: "3D", exact: true }).click();
  await page.getByText("Layers", { exact: true }).click();
  await page.getByRole("checkbox", { name: "Zoning districts" }).check();
  await expect(
    page.getByRole("link", { name: /City of Ann Arbor zoning districts/ }),
  ).toBeVisible();
  await page.getByText("Layers", { exact: true }).click();
  await page.getByLabel("Property type").selectOption("Single-family");
  await expect(page.locator(".re-open-record")).toHaveCount(1);
  await page.getByLabel("Property type").selectOption("");
  await page.getByRole("button", { name: "Save 111 QA ARBOR ST" }).click();
  await page.getByRole("button", { name: "Compare 111 QA ARBOR ST" }).click();
  await page.getByRole("button", { name: "Compare 122 QA ARBOR ST" }).click();
  await page
    .getByRole("navigation", { name: "Real estate tools" })
    .getByRole("button", { name: "Compare 2" })
    .click();
  await expect(
    page.getByRole("table", { name: "Property comparison" }),
  ).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: /111 QA ARBOR/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Market", exact: true }).click();
  await expect(page.getByText("Active sale asking prices")).toBeVisible();
  await expect(
    page.getByText(/Asking-price distribution.*1 observation/),
  ).toBeVisible();
  await expect(page.getByText(/2 sales.*2026-03 to 2026-05/)).toBeVisible();
  await expect(
    page.getByLabel("2026-05 median sale price $400,000"),
  ).toBeVisible();
  await page.getByLabel("Listing market").selectOption("rent");
  await expect(page.getByText(/0 active rent listings/)).toBeVisible();
  await expect(page.getByText("Active sale asking prices")).toHaveCount(0);
  await page.getByRole("button", { name: "Saved 1" }).click();
  await record.click();
  const panel = page.getByRole("region", { name: "Selected property" });
  await expect(
    panel.getByRole("heading", { name: "111 QA ARBOR ST", exact: true }),
  ).toBeVisible();
  await expect(map.getByRole("button", { name: "Property" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The map toolbar mounts before the orbit command has a scene to target.
  await expect(page.getByLabel(/Exterior model of 111 QA ARBOR/)).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Orbit right" }).click();
  await expect(panel.getByText("090920315003")).toBeVisible();
  await page.getByRole("button", { name: "Back to map" }).click();
  await expect(page.getByLabel(/Exterior model of 111 QA ARBOR/)).toHaveCount(
    0,
  );
  await page.getByText("Workspaces", { exact: true }).click();
  await page.getByRole("link", { name: "Explore Map", exact: true }).click();
  await expect(page).toHaveURL(/\/map$/, { timeout: 15_000 });
  expect(mapErrors).toEqual([]);
});

test("a shared property opens licensed tours, nearby directions and enquiries", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.route("**/api/realworld/world?*", (route) =>
    route.fulfill({ json: { features: [] } }),
  );
  await page.route("**/real-estate-media/*.webp", (route) =>
    route.fulfill({ body: testImage, contentType: "image/png" }),
  );
  await page.route("**/api/map/route?*", (route) => {
    const parameters = new URL(route.request().url()).searchParams;
    const points = ["from", "to"].map((key) =>
      parameters.get(key)!.split(",").map(Number),
    );
    expect(parameters.get("mode")).toBe("pedestrian");
    return route.fulfill({
      json: { routes: [{ points, km: 0.3, seconds: 233 }] },
    });
  });
  await page.goto("/maps/real-estate?property=a-101");
  const panel = page.getByRole("region", { name: "Selected property" });
  await panel.getByRole("button", { name: "Interior" }).click();
  // The lazy tour creates its own WebGL context alongside the property scene.
  const panorama = panel.getByLabel(/QA hall 360-degree view/);
  await expect(panorama).toBeVisible({ timeout: 15_000 });
  await expect(panorama.getByRole("status")).toHaveCount(0);
  await panorama.getByRole("button", { name: "QA study", exact: true }).click();
  await expect(panel.getByRole("img", { name: "QA study" })).toBeVisible();
  await panel.getByRole("button", { name: "View floor plan" }).click();
  await expect(
    panel.getByRole("img", { name: "Authorized floor plan" }),
  ).toBeVisible();
  await expect(
    panel.locator("figcaption").filter({ hasText: /AI-generated concept/ }),
  ).toBeVisible();
  await panel
    .getByRole("button", { name: "Expand photo", exact: false })
    .click();
  const gallery = page.getByRole("dialog", { name: "Expanded gallery" });
  await expect(gallery).toContainText("AI-generated concept");
  await gallery.getByRole("button", { name: "Close gallery" }).click();
  await panel.getByLabel("Available tours").selectOption("unit-two");
  await expect(
    panel.getByRole("img", { name: "QA unit living area" }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "View floor plan" }).click();
  await expect(
    panel.getByRole("img", { name: "Authorized floor plan" }),
  ).toHaveAttribute("src", "/real-estate-media/qa-unit-plan.webp");
  await panel.getByRole("button", { name: "Nearby" }).click();
  await expect(panel.getByText("Intersects", { exact: true })).toBeVisible();
  await panel.locator(".re-nearby button").first().click();
  await expect(
    panel.getByText(/0.3 km · 4 min by the mapped network/),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Enquire" }).click();
  await panel.getByLabel("Name", { exact: true }).fill("QA Visitor");
  await panel.getByLabel("Email", { exact: true }).fill("qa@example.com");
  await panel
    .getByLabel("Message", { exact: true })
    .fill("Please send the authorized listing information.");
  await panel
    .getByRole("checkbox", { name: /Store my contact details/ })
    .check();
  await panel.getByRole("button", { name: "Submit enquiry" }).click();
  await expect(panel.getByText(/Enquiry saved. Reference/)).toBeVisible();
  await expect(page).toHaveURL(/property=a-101/);
  await page.reload();
  await expect(
    panel.getByRole("heading", { name: "111 QA ARBOR ST", exact: true }),
  ).toBeVisible();
});

test("losing the panorama renderer keeps the photo and room navigation available", async ({
  page,
}) => {
  await page.route("**/real-estate-media/*.webp", (route) =>
    route.fulfill({ body: testImage, contentType: "image/png" }),
  );
  await page.goto("/maps/real-estate?property=a-101");
  const panel = page.getByRole("region", { name: "Selected property" });
  await panel.getByRole("button", { name: "Interior" }).click();
  const panorama = panel.getByLabel(/QA hall 360-degree view/);
  await expect(panorama.getByRole("button", { name: "QA study" })).toBeVisible({
    timeout: 15_000,
  });
  await panorama.locator("canvas").dispatchEvent("webglcontextlost");
  await expect(
    panel.getByRole("img", { name: "QA hall panoramic photograph" }),
  ).toBeVisible();
  await expect(panel.getByLabel("Zoom in panorama")).toHaveCount(0);
  await panel.getByRole("button", { name: "QA study" }).click();
  await expect(panel.getByRole("img", { name: "QA study" })).toBeVisible();
});

test("browser history restores the browsing mode and clears a property route", async ({
  page,
}) => {
  await page.route("**/api/map/route?*", (route) => {
    const parameters = new URL(route.request().url()).searchParams;
    const points = ["from", "to"].map((key) =>
      parameters.get(key)!.split(",").map(Number),
    );
    return route.fulfill({
      json: { routes: [{ points, km: 0.3, seconds: 233 }] },
    });
  });
  await page.goto("/maps/real-estate");
  const map = page.getByRole("group", { name: "Map mode" });
  const overhead = map.getByRole("button", { name: "2D", exact: true });
  const property = map.getByRole("button", { name: "Property", exact: true });
  await overhead.click();
  await page
    .getByRole("searchbox", { name: "Address or property name" })
    .fill("QA Arbor");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page
    .locator(".re-open-record")
    .filter({ hasText: "111 QA ARBOR ST" })
    .click();

  const panel = page.getByRole("region", { name: "Selected property" });
  const routeStatus = panel.getByText(/0.3 km · 4 min by the mapped network/);
  await expect(property).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "Nearby" }).click();
  await panel.locator(".re-nearby button").first().click();
  await expect(routeStatus).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/real-estate$/);
  await expect(panel).toHaveCount(0);
  await expect(overhead).toHaveAttribute("aria-pressed", "true");
  await expect(property).toBeDisabled();

  await page.goForward();
  await expect(
    panel.getByRole("heading", { name: "111 QA ARBOR ST" }),
  ).toBeVisible();
  await expect(property).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "Nearby" }).click();
  await expect(routeStatus).toHaveCount(0);
});

test("property workspace stays usable at phone width and passes automated accessibility checks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Exercise the provider attribution even when the tile service is unavailable.
  const tileHeaders = { "Access-Control-Allow-Origin": "*" };
  await page.route("https://tiles.openfreemap.org/planet", (route) =>
    route.fulfill({
      headers: tileHeaders,
      json: {
        tilejson: "3.0.0",
        tiles: ["https://tiles.openfreemap.org/qa/{z}/{x}/{y}.pbf"],
        attribution:
          '<a href="https://openfreemap.org">OpenFreeMap</a> · <a href="https://openmaptiles.org">OpenMapTiles</a> · Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    }),
  );
  await page.route("https://tiles.openfreemap.org/qa/**", (route) =>
    route.fulfill({
      headers: tileHeaders,
      contentType: "application/vnd.mapbox-vector-tile",
      body: Buffer.alloc(0),
    }),
  );
  await page.goto("/maps/real-estate?property=a-102");
  await expect(
    page.getByRole("heading", { name: "122 QA ARBOR ST" }),
  ).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    width: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.width + 1);
  await page.getByRole("button", { name: "Close property details" }).click();
  await expect(
    page.getByRole("searchbox", { name: "Address or property name" }),
  ).toBeVisible();
  const attribution = page.locator(".re-map-wrap .maplibregl-ctrl-attrib");
  const links = attribution.getByRole("link", { includeHidden: true });
  // Explore adds local inventory credits alongside the three global credits.
  for (const href of [
    "https://openfreemap.org",
    "https://openmaptiles.org",
    "https://www.openstreetmap.org/copyright",
    "/map-licenses/credits.html",
  ])
    await expect(
      attribution.locator('a[href="' + href + '"]').first(),
    ).toBeAttached();
  if (!(await links.first().isVisible()))
    await attribution.locator("summary").click();
  await expect(links.first()).toBeVisible();
  await expect(links.first()).toHaveCSS("text-decoration-line", "underline");
  const zoom = page.locator(".re-map-wrap .maplibregl-ctrl-zoom-in");
  const before = await zoom.boundingBox();
  await attribution.locator("summary").click();
  await expect(links.first()).toBeHidden();
  expect(await zoom.boundingBox()).toEqual(before);
  await attribution.locator("summary").click();
  await expect(links.first()).toBeVisible();
  expect(await zoom.boundingBox()).toEqual(before);
  const { violations } = await new AxeBuilder({ page })
    .include(".re-workspace")
    .analyze();
  expect(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
});

test("a building keeps its identity and a unique address, vacant land stays unmodeled", async ({
  request,
  page,
}) => {
  const detail = await (
    await request.get("/api/real-estate/properties?id=b-201")
  ).json();
  expect(detail.property).toMatchObject({
    id: "b-201",
    name: "QA Cedar House",
    address: "111 QA ARBOR ST",
    listing: null,
  });
  expect(detail.media).toBeNull();
  await page.goto("/maps/real-estate?property=p-103");
  await expect(
    page.getByText("Vacant land", { exact: true }).last(),
  ).toBeVisible();
  await expect(page.locator(".re-scene")).toHaveCount(0);
  await page.getByRole("button", { name: "Interior", exact: true }).click();
  await expect(page.getByRole("button", { name: "Walk inside" })).toHaveCount(
    0,
  );
});

test("walkthrough clips movement to actual walls, openings, furniture and courtyards", async ({
  request,
}) => {
  const data: Detail = await (
    await request.get("/api/real-estate/properties?id=a-101")
  ).json();
  const projection = frame(data.property.coordinate);
  const ring = (d: number) =>
    [
      [-d, -d],
      [d, -d],
      [d, d],
      [-d, d],
      [-d, -d],
    ].map(([x, z]) => projection.toGeo(x, z));
  data.buildings[0].geometry = {
    type: "MultiPolygon",
    coordinates: [[ring(11), ring(2)], [ring(1)]],
  };
  const parts = siteParts(data);
  expect(parts).toHaveLength(2);
  const part = parts.find((p) => !p.atAddress)!;
  expect(part.size).toBeCloseTo(468);
  const site = makeSite(part, data, [])!;
  expect(site.height).toBe(9.1);
  expect(walkable(site, site.walls, site.rooms[0].at)).toBe(true);
  expect(walkable(site, site.walls, [0, 0])).toBe(false);
  expect(walkable(site, site.walls, [0, -11])).toBe(false);
  expect(walkable(site, site.walls, [0, -23])).toBe(false);
  expect(walkable(site, site.walls, [0, site.rooms[1].start])).toBe(true);
  expect(walkable(site, site.walls, [3, site.rooms[1].start])).toBe(false);
  expect(walkable(site, [[-1, -3, 1, -1]], [0, -2])).toBe(false);
});

test("phone walkthrough supports estimated heights, a local-only scene, movement, room jumps and exit", async ({
  page,
}) => {
  test.setTimeout(55000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && /WebGL|shader/i.test(msg.text()))
      errors.push(msg.text());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/realworld/world?*", (r) =>
    r.fulfill({ json: { features: [] } }),
  );
  await page.goto("/maps/real-estate?property=a-102");
  const scene = page.locator(".re-scene");
  const enter = scene.getByRole("button", { name: "Enter building" });
  await expect(enter).toBeVisible({ timeout: 20000 });
  await expect(scene).toContainText("height and roof");
  await expect(page.locator(".re-footprint-preview image")).toHaveAttribute(
    "href",
    /naip-2024/,
  );
  await expect(
    scene.getByRole("link", { name: /Street View/ }),
  ).toHaveAttribute("href", /map_action=pano&viewpoint=/);
  await enter.click();
  const marker = scene.locator(".re-room-plan g");
  await expect(marker).toHaveAttribute("transform", /translate/);
  await expect(scene).toContainText("Simulated interior");
  const initial = await marker.getAttribute("transform");
  await page.keyboard.down("w");
  await expect(marker).not.toHaveAttribute("transform", initial!);
  await page.keyboard.up("w");
  const moved = await marker.getAttribute("transform");
  const forward = scene.getByRole("button", { name: "Walk forward" });
  await forward.hover();
  await page.mouse.down();
  await expect(marker).not.toHaveAttribute("transform", moved!);
  await page.mouse.up();
  const beforeJump = await marker.getAttribute("transform");
  await scene.getByLabel("Jump to room").selectOption("1");
  await expect(marker).not.toHaveAttribute("transform", beforeJump!);
  await expect(marker).toHaveAttribute("transform", /translate\(0 -/);
  await page.keyboard.press("Escape");
  await expect(enter).toBeVisible();
  await page.getByRole("button", { name: "Interior", exact: true }).click();
  await page.getByRole("button", { name: "Walk inside" }).click();
  await scene.getByRole("button", { name: "Exit building" }).click();
  await page.getByRole("button", { name: "Back to map" }).click();
  await expect(page).toHaveURL(/real-estate$/);
  await expect(scene).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("citywide tours count each footprint once and keep active sales separate", async ({
  request,
}) => {
  const api = "/api/real-estate/properties?";
  const tours = await (await request.get(api + "collection=apartments")).json();
  expect(tours).toMatchObject({
    total: 1,
    partial: false,
    mapped: true,
    records: [
      {
        id: "a-105",
        category: "Multifamily",
        tourAddressCount: 2,
        listing: null,
      },
    ],
    tourMap: [{ id: "a-105", buildingId: "b-205", name: "105 HILL TEST CT" }],
  });
  expect(JSON.stringify(tours)).not.toContain("QA_PRIVATE_FIELD");
  const sales = await (await request.get(api + "collection=sale")).json();
  expect(sales).toMatchObject({
    total: 1,
    records: [{ id: "a-101", listing: { status: "active", kind: "sale" } }],
  });
  for (const query of [
    "page=1",
    "collection=apartments&page=-1",
    "collection=sale&q=Arbor",
    "collection=unknown",
  ]) {
    expect((await request.get(api + query)).status()).toBe(400);
  }
});

test("apartment examples stay inside the exterior and all rooms are connected around furniture", async ({
  request,
}) => {
  const data: Detail = await (
    await request.get("/api/real-estate/properties?id=a-105")
  ).json();
  const projection = frame(data.property.coordinate);
  const square = (r: number) =>
    [
      [-r, -r],
      [r, -r],
      [r, r],
      [-r, r],
      [-r, -r],
    ].map(([x, z]) => projection.toGeo(x, z));
  data.buildings[0].geometry = {
    type: "Polygon",
    coordinates: [square(15), square(4)],
  };
  const site = makeSite(siteParts(data)[0], data, [])!;
  const plans = apartmentPlans(site);
  expect(plans.map((plan) => plan.separate)).toEqual([true, true, false]);
  for (const plan of plans) {
    const { blocks } = apartmentInterior(plan, site);
    const points = Array.from({ length: 9 }, (_, i) => i / 8);
    for (const x of points)
      for (const z of points) {
        const point = toBuilding(plan, [
          0.01 + x * (plan.width - 0.02),
          0.01 + z * (plan.depth - 0.02),
        ]);
        expect(contains(point, site.rings)).toBe(true);
      }
    // A 10 cm flood fill catches inaccessible door gaps as well as bad spawns.
    const cell = ([x, z]: number[]) => [Math.round(10 * x), Math.round(10 * z)];
    const queue = [cell(plan.rooms[0].at)];
    const reachable = new Set([queue[0].join(",")]);
    for (const [x, z] of queue) {
      for (const [u, v] of [
        [x + 1, z],
        [x - 1, z],
        [x, z + 1],
        [x, z - 1],
      ]) {
        const key = u + "," + v;
        if (!reachable.has(key) && walkable(plan, blocks, [u / 10, v / 10])) {
          reachable.add(key);
          queue.push([u, v]);
        }
      }
    }
    for (const room of plan.rooms) {
      expect(walkable(plan, blocks, room.at), room.name).toBe(true);
      expect(reachable.has(cell(room.at).join(",")), room.name).toBe(true);
    }
  }
});

test("open a citywide tour, inspect the entrance, switch apartments and return to the map", async ({
  page,
}) => {
  test.setTimeout(65000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/realworld/world?*", (route) =>
    route.fulfill({ json: { features: [] } }),
  );
  await page.goto("/maps/real-estate");
  await page.getByRole("button", { name: "Apartments & condos" }).click();
  const card = page
    .locator(".re-open-record")
    .filter({ hasText: "105 HILL TEST CT" });
  await expect(card).toContainText("2 mapped addresses");
  await card.click();
  const scene = page.locator(".re-scene");
  await scene
    .getByRole("button", { name: "Front door" })
    .click({ timeout: 20000 });
  await expect(scene.getByRole("button", { name: "Orbit" })).toBeVisible();
  await scene.getByRole("button", { name: "Enter building" }).click();
  const space = scene.getByLabel("Simulated space");
  await expect(space).toContainText("Studio");
  await space.selectOption("2");
  await expect(scene.getByLabel("Jump to room")).toContainText("Sleeping area");
  await scene.getByLabel("Simulated floor").selectOption("1");
  await scene.getByLabel("Jump to room").selectOption({ label: "Bathroom" });
  await expect(scene).toContainText("Layout and furnishings are estimated");
  await space.selectOption("-1");
  await expect(scene).not.toContainText("sq ft example");
  await scene.getByRole("button", { name: "Exit building" }).click();
  const addresses = page.getByLabel(/Addresses in this building/);
  await expect(addresses.locator("option")).toHaveCount(2);
  await addresses.selectOption("a-106");
  await expect(page).toHaveURL(/property=a-106/);
  await expect(
    page.getByRole("heading", { name: "106 HILL TEST CT" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to map" }).click();
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: "For sale", exact: true }).click();
  await expect(page.locator(".re-open-record")).toHaveCount(1);
  await expect(page.locator(".re-open-record")).toContainText(
    "111 QA ARBOR ST",
  );
  expect(errors).toEqual([]);
});

test("automatic rendering respects the requested task and configured models", () => {
  expect(selectModel("auto", "gold", ["depth", "wan"])).toBe("depth");
  expect(selectModel("auto", "stage", ["depth", "wan"])).toBe("wan");
  expect(selectModel("auto", "sofa", ["depth"])).toBeUndefined();
  expect(selectModel("depth", "renovate", ["depth", "ltx23"])).toBeUndefined();
  expect(selectModel("ltx25", "original", ["depth"])).toBeUndefined();
  expect(selectModel("auto", "original", [])).toBeUndefined();
});

test("only licensed originals are accepted by the visualization service", async ({
  request,
}) => {
  const endpoint = "/api/real-estate/visualizations";
  const origin = new URL((await request.get(endpoint)).url()).origin;
  const data = {
    property: "a-101",
    photo: "/real-estate-media/qa-study.webp",
    model: "auto",
    motion: "rise",
    look: "original",
    seconds: 2,
    quality: "preview",
    aspect: "wide",
  };
  for (const photo of [
    "/real-estate-media/qa-concept.webp",
    "/real-estate-media/qa-hall.webp",
    "/real-estate-media/qa-plan.webp",
    "../other.jpg",
  ]) {
    const response = await request.post(endpoint, {
      headers: { Origin: origin },
      data: { ...data, photo },
    });
    expect(response.status()).toBe(403);
  }
  expect(
    (
      await request.post(endpoint, {
        headers: { Origin: "https://example.invalid" },
        data,
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post(endpoint, {
        headers: { Origin: origin },
        data: { ...data, property: "a-102" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post(endpoint, {
        headers: { Origin: origin },
        data: { ...data, seconds: 3600 },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post(endpoint, {
        headers: { Origin: origin },
        data: { ...data, model: "depth", look: "stage" },
      })
    ).status(),
  ).toBe(503);
  expect(
    (await request.get(endpoint + "?id=missing&asset=depth")).status(),
  ).toBe(404);
});

test("camera presets stop on user input and the studio keeps concept images separate", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.route("**/api/realworld/world?*", (route) =>
    route.fulfill({ json: { features: [] } }),
  );
  await page.route("**/real-estate-media/*.webp", (route) =>
    route.fulfill({ body: testImage, contentType: "image/png" }),
  );
  await page.route("**/api/real-estate/visualizations*", (route) => {
    const method = route.request().method();
    if (method === "GET" && !route.request().url().includes("?"))
      return route.fulfill({ json: { models: ["depth"] } });
    if (method === "POST")
      expect(route.request().postDataJSON()).toMatchObject({
        property: "a-101",
        photo: "/real-estate-media/qa-study.webp",
        model: "auto",
      });
    return route.fulfill({
      json: {
        id: "test",
        model: "depth",
        progress: 24,
        state: method === "DELETE" ? "cancelled" : "running",
      },
    });
  });
  await page.goto("/maps/real-estate?property=a-101");
  const preset = page.getByLabel("Camera preset");
  await preset.selectOption("Building orbit");
  const stop = page.getByRole("button", { name: "Stop camera" });
  await expect(stop).toBeVisible();
  const canvas = page.locator(".re-stage canvas");
  await canvas.click({ position: { x: 150, y: 200 } });
  await expect(stop).toHaveCount(0);
  await preset.selectOption("Vertical crane");
  await stop.click();
  await expect(stop).toHaveCount(0);
  await page.getByRole("button", { name: "Studio", exact: true }).click();
  const sources = page.getByLabel("Source photograph");
  await expect(sources.locator("option")).toHaveCount(2);
  await expect(sources).not.toContainText("QA staging");
  await page.getByRole("button", { name: "Generate concept" }).click();
  await expect(page.locator(".re-studio progress")).toHaveAttribute(
    "value",
    "24",
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Generation cancelled.")).toBeVisible();
});

test("price markers align with city coordinates and clusters expand without losing map state", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    window.addEventListener("estate-map-benchmark", (event) => {
      window.exploreMap = (event as CustomEvent).detail.map;
    });
  });
  await page.goto("/maps/real-estate");
  await expect(page.locator(".re-map-canvas")).toHaveAttribute(
    "data-map-ready",
    "true",
    { timeout: 20000 },
  );
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.exploreMap
          .queryRenderedFeatures({ layers: ["re-points"] })
          .map((p) => p.properties.offer),
      ),
    )
    .toContain("$420,000 · For sale");
  const location = await page.evaluate(() => {
    const map = window.exploreMap;
    const record = map
      .queryRenderedFeatures({ layers: ["re-points"] })
      .find((f) => f.properties.id === "a-101")!;
    if (record.geometry.type !== "Point") throw Error("Missing address");
    map.jumpTo({ zoom: 13, bearing: 19 });
    return record.geometry.coordinates;
  });
  expect(location[0]).toBeCloseTo(-83.7451, 5);
  expect(location[1]).toBeCloseTo(42.281, 5);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.exploreMap.queryRenderedFeatures({ layers: ["re-clusters"] })
            .length,
      ),
    )
    .toBeGreaterThan(0);
  const point = await page.evaluate(() => {
    const map = window.exploreMap;
    const g = map.queryRenderedFeatures({ layers: ["re-clusters"] })[0]
      .geometry;
    if (g.type !== "Point") throw Error("Missing cluster");
    const { x, y } = map.project(g.coordinates as [number, number]);
    return { x, y };
  });
  await page.locator(".re-map-canvas canvas").click({ position: point });
  await expect
    .poll(() => page.evaluate(() => window.exploreMap.getZoom()))
    .toBeGreaterThan(13);
  const pose = () =>
    page.evaluate(() => {
      const map = window.exploreMap;
      return [...map.getCenter().toArray(), map.getZoom(), map.getBearing()];
    });
  const before = await pose();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  (await pose()).forEach((value, i) => expect(value).toBeCloseTo(before[i], 5));
});

test("map fullscreen returns to the website fullscreen session", async ({
  page,
}) => {
  await page.goto("/maps/real-estate", { waitUntil: "domcontentloaded" });
  const map = page.locator(".re-map-wrap");
  const toggle = map.locator("button.re-expand");
  await expect(toggle).toBeVisible();
  await page.evaluate(() => document.documentElement.requestFullscreen());
  await toggle.click();
  await expect
    .poll(() => map.evaluate((el) => document.fullscreenElement === el))
    .toBe(true);
  await toggle.click();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.fullscreenElement === document.documentElement,
      ),
    )
    .toBe(true);
  await page.evaluate(() => document.exitFullscreen());
});
