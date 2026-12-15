import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`Explore Map zoom stays in place when credits load at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    let releaseTiles!: () => void;
    const delayed = new Promise<void>((resolve) => {
      releaseTiles = resolve;
    });
    await page.route("https://tiles.openfreemap.org/planet", async (route) => {
      await delayed;
      await route.fulfill({
        json: {
          tilejson: "3.0.0",
          tiles: ["https://tiles.openfreemap.org/qa/{z}/{x}/{y}.pbf"],
        },
      });
    });
    await page.route("https://tiles.openfreemap.org/qa/**", (route) =>
      route.fulfill({ body: "", contentType: "application/x-protobuf" }),
    );
    await page.route("**/api/map/city/tiles/**", async (route) => {
      await delayed;
      await route.continue();
    });
    try {
      const tileMetadata = page.waitForResponse(
        "https://tiles.openfreemap.org/planet",
      );
      await page.goto("/map", { waitUntil: "domcontentloaded" });
      const zoom = page.getByRole("button", { name: "Zoom in", exact: true });
      await expect(zoom).toBeVisible();
      const before = await zoom.boundingBox();
      releaseTiles();
      await tileMetadata;
      const attribution = page.locator(".maplibregl-ctrl-attrib-inner");
      await expect(attribution).toContainText("City objects");
      await expect(attribution).toContainText("OpenFreeMap");
      await expect(attribution).toContainText("OpenStreetMap contributors");
      const after = await zoom.boundingBox();
      expect(before).not.toBeNull();
      expect(after).not.toBeNull();
      expect(after!.x).toBeCloseTo(before!.x, 0);
      expect(after!.y).toBeCloseTo(before!.y, 0);
    } finally {
      releaseTiles();
    }
  });
}

test("mapping workspaces are discoverable and reachable entirely by keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const directory = page.getByRole("region", { name: "Workspaces" });
  await expect(
    directory.getByRole("link", { name: "Data Ingestion Pipeline", exact: true }),
  ).toHaveAttribute("href", "/tools/geodata-engine");
  await expect(
    directory.getByRole("link", { name: "MapDiff AI", exact: true }),
  ).toHaveAttribute("href", "/tools/mapdiff-ai");
  await page.getByRole("link", { name: "Open Explore Map" }).press("Enter");
  await expect(page).toHaveURL("/map");

  const summary = page.locator(".instrument-header summary");
  const nav = page.getByRole("navigation", { name: "Project workspace" });
  await summary.press("Enter");
  await expect(nav).toBeVisible();
  await expect(nav.getByText("Mapping", { exact: true })).toBeVisible();
  await expect(
    nav.getByRole("link", { name: "Data Ingestion Pipeline", exact: true }),
  ).toBeVisible();
  const mapdiff = nav.getByRole("link", {
    name: "MapDiff AI",
    exact: true,
  });
  await mapdiff.press("Enter");
  await expect(page).toHaveURL("/tools/mapdiff-ai");
  await expect(summary).toBeFocused();
  await summary.press("Enter");
  await expect(mapdiff).toHaveAttribute("aria-current", "page");
  await mapdiff.press("Escape");
  await expect(nav).toBeHidden();
  await expect(summary).toBeFocused();
});

test("WebAssembly permission stays on the embedded World Simulation document", async ({
  request,
}) => {
  const shell = await request.get("/maps/gaming-simulation");
  const engine = await request.get("/gaming-simulation/index.html");
  await expect(shell).toBeOK();
  await expect(engine).toBeOK();
  const shellScripts = shell
    .headers()
    ["content-security-policy"].split(";")
    .find((directive) => directive.trim().startsWith("script-src "));
  const engineScripts = engine
    .headers()
    ["content-security-policy"].split(";")
    .find((directive) => directive.trim().startsWith("script-src "));
  expect(shellScripts?.trim().split(/\s+/)).not.toContain("'wasm-unsafe-eval'");
  expect(engineScripts?.trim().split(/\s+/)).toContain("'wasm-unsafe-eval'");
  expect(engineScripts?.trim().split(/\s+/)).not.toContain("'unsafe-eval'");
});

test("a native workspace link keeps keyboard focus when scripts arrive late", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route("**/_next/static/**", (route) =>
    route.request().resourceType() === "script"
      ? route.abort()
      : route.continue(),
  );
  await page.goto("/map");
  await page.unroute("**/_next/static/**");
  const summary = page.locator(".workspace-switcher summary");
  await summary.press("Enter");
  const menu = page.getByRole("navigation", { name: "Project workspace" });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await menu.getByRole("link", { name: "MapDiff AI" }).press("Enter");
  await expect(page).toHaveURL("/tools/mapdiff-ai");
  await expect(summary).toBeFocused();
  await expect(page.getByRole("link", { name: "Settings" })).toBeVisible();
  const title = page.locator(".instrument-title");
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
});

test("a full page load from another tool leaves focus outside the switcher", async ({
  page, baseURL,
}) => {
  // This check covers header focus, so keep live map tile requests out of it.
  await page.route("https://tiles.openfreemap.org/**", (route) => route.abort());
  await page.goto("/map", {
    referer: new URL("/maps/realworld-simulation", baseURL).href,
    waitUntil: "domcontentloaded",
  });
  // Wait for the hydrated menu before asserting that focus stayed put.
  await expect(page.locator('.workspace-switcher a[href="/tools/mapdiff-ai"]')).toHaveCount(1);
  await expect(page.locator(".workspace-switcher summary")).not.toBeFocused();
});
