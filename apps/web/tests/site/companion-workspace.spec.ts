import { expect, test, type Page } from "@playwright/test";

async function chooseWorkspace(page: Page, name: string) {
  await page
    .getByText("Workspaces", { exact: true })
    .filter({ visible: true })
    .click();
  await page
    .getByRole("navigation", { name: "Project workspace" })
    .getByRole("link", { name, exact: true })
    .click();
}

test("Roadmate follows 3D Emission Map in both directories and switches within the same workspace", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const directory = page.getByRole("region", { name: "Workspaces" });
  const emissions = directory.getByRole("link", { name: "3D Emission Map" });
  const emissionsHref = "/tools/ndc-data-explorer";
  const roadmateHref = "/tools/autonomy-roadmate";
  const hrefs = await directory
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(hrefs.indexOf(emissionsHref)).toBeGreaterThanOrEqual(0);
  expect(hrefs[hrefs.indexOf(emissionsHref) + 1]).toBe(roadmateHref);
  await page.setViewportSize({ width: 390, height: 844 });
  await emissions.click();
  const menu = page.locator(".instrument-header summary");
  await menu.click();
  const nav = page.getByRole("navigation", { name: "Project workspace" });
  const links = await nav
    .getByRole("link")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(links.indexOf(emissionsHref)).toBeGreaterThanOrEqual(0);
  expect(links[links.indexOf(emissionsHref) + 1]).toBe(roadmateHref);
  await nav.getByRole("link", { name: "Autonomy Roadmate" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/tools/autonomy-roadmate");
  await expect(
    page.getByRole("heading", { name: "Autonomy Roadmate", exact: true }),
  ).toBeVisible();
  await menu.click();
  await expect(
    nav.getByRole("link", { name: "Autonomy Roadmate" }),
  ).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(page).toHaveURL("/tools/ndc-data-explorer");
  await expect(menu).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
});

test("companion workspace keeps navigation on SherpAI at phone widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 850 });
  await page.goto("/tools/a2-footprints");
  await expect(page.getByRole("heading", { name: "CV Building Footprints", exact: true })).toBeVisible();
  await page
    .getByText("Workspaces", { exact: true })
    .filter({ visible: true })
    .click();
  const nav = page.getByRole("navigation", { name: "Project workspace" });
  await expect(
    nav.getByRole("link", { name: "CV Building Footprints", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Traffic GeoAI" }).click();
  await expect(page).toHaveURL("/tools/traffic-geoai");
  await expect(
    page.getByRole("heading", { name: "Traffic GeoAI", exact: true }).first(),
  ).toBeVisible();
  expect(page.context().pages()).toEqual([page]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  const policy = await page.request.get("/tools/traffic-geoai");
  const map = await page.request.get("/map");
  const site = await page.request.get("/work");
  const workspacePolicy = policy.headers()["content-security-policy"];
  expect(workspacePolicy).toContain("frame-src");
  expect(map.headers()["content-security-policy"]).toBe(workspacePolicy);
  expect(site.headers()["content-security-policy"]).not.toContain("frame-src");
});

test("browser history and workspace switching preserve the live map and its basemap", async ({
  page,
}) => {
  await page.goto("/map");
  const canvas = page.locator(".nav-map canvas");
  await expect(canvas).toBeVisible();
  const original = await canvas.elementHandle();
  const basemap = page.getByRole("combobox", { name: "Basemap" });
  await basemap.selectOption("Dark");
  const topDocuments: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      topDocuments.push(request.url());
    }
  });

  await chooseWorkspace(page, "ThermalPredict AI");
  await expect(page).toHaveURL("/tools/thermalpredict-ai");
  await expect(canvas).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL("/map");
  await expect(canvas).toBeVisible();
  await expect(basemap).toHaveValue("Dark");
  expect(
    await canvas.evaluate((node, previous) => node === previous, original),
  ).toBe(true);
  await page.goForward();
  await expect(page).toHaveURL("/tools/thermalpredict-ai");
  await chooseWorkspace(page, "Explore Map");
  await expect(canvas).toBeVisible();
  expect(
    await canvas.evaluate((node, previous) => node === previous, original),
  ).toBe(true);
  expect(topDocuments).toEqual([]);
  await original?.dispose();
});

test("driving simulation workspace link survives a pointer focus change", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/map");
  const summary = page.locator(".instrument-header summary");
  await summary.click();
  const link = page.getByRole("link", {
    name: "Driving Simulation",
    exact: true,
  });
  const bounds = await link.boundingBox();
  expect(bounds).not.toBeNull();
  if (!bounds) throw new Error("Workspace menu link is missing");
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  // WebKit transfers focus out of the menu between pointerdown and pointerup.
  await page
    .locator("main")
    .first()
    .evaluate((main) => {
      main.tabIndex = -1;
      main.focus();
    });
  await page.mouse.up();
  await expect(page).toHaveURL(/\/maps\/realworld-simulation$/);
  await expect(
    page.getByRole("heading", { name: "Driving Simulation", exact: true }),
  ).toBeVisible();
});
