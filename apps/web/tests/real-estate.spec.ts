import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import {
  filterRecords,
  initialFilters,
} from "../src/features/real-estate/filters";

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

test("workspace supports discovery, 3D, parcels, favorites, comparison, tours and enquiries", async ({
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
    response.url().endsWith("/realworld/ann-arbor-naip-2022.webp"),
  );
  await map.getByRole("button", { name: "Aerial" }).click();
  expect((await aerial).ok()).toBe(true);
  await expect(
    page.getByText("USDA NAIP · Ann Arbor 2022", { exact: true }),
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
  await page.getByRole("button", { name: "Orbit right" }).click();
  await expect(panel.getByText("090920315003")).toBeVisible();
  await panel.getByRole("button", { name: "Interior" }).click();
  await expect(panel.getByLabel(/QA hall 360-degree view/)).toBeVisible();
  await panel
    .getByLabel(/QA hall 360-degree view/)
    .getByRole("button", { name: "QA study", exact: true })
    .click();
  await expect(panel.getByRole("img", { name: "QA study" })).toBeVisible();
  await panel.getByRole("button", { name: "View floor plan" }).click();
  await expect(
    panel.getByRole("img", { name: "Authorized floor plan" }),
  ).toBeVisible();
  await expect(panel.getByText(/AI-generated concept/)).toBeVisible();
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
  await page.getByText("Workspaces", { exact: true }).click();
  await page.getByRole("link", { name: "Explore Map", exact: true }).click();
  await expect(page).toHaveURL(/\/map$/);
  expect(mapErrors).toEqual([]);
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
  await expect(links).toHaveCount(3);
  if (!(await links.first().isVisible()))
    await attribution.locator("summary").click();
  await expect(links.first()).toBeVisible();
  await expect(links.first()).toHaveCSS("text-decoration-line", "underline");
  const { violations } = await new AxeBuilder({ page })
    .include(".re-workspace")
    .analyze();
  expect(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
});
