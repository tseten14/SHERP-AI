import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 1512, height: 763 },
  deviceScaleFactor: 2,
  launchOptions: {
    args: ["--enable-unsafe-swiftshader"],
  },
});

test("the workspace header and map fill the viewport at laptop and phone widths", async ({
  page,
}) => {
  await page.goto("/map");
  const toolbar = page.getByRole("navigation", { name: "Map modes" });
  const map = page.getByLabel("Interactive map of Ann Arbor");
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(page.locator("body > .site-header")).toBeHidden();
    await expect(page.getByRole("contentinfo")).toHaveCount(0);
    await expect(toolbar).toBeVisible();
    const switcher = page.getByText("Workspaces", { exact: true });
    await switcher.click();
    await expect(
      page
        .getByRole("navigation", { name: "Project workspace" })
        .getByRole("link", { name: "Traffic GeoAI" }),
    ).toHaveAttribute("href", "/tools/traffic-geoai");
    await switcher.click();
    const header = page.locator(".instrument-header");
    const headerBox = await header.boundingBox();
    const mapBox = await map.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(mapBox).not.toBeNull();
    expect(headerBox!.y).toBe(0);
    expect(mapBox!.y).toBeCloseTo(headerBox!.y + headerBox!.height, 0);
    expect(mapBox!.y + mapBox!.height).toBeCloseTo(viewport.height, 0);
    expect(mapBox!.width).toBe(viewport.width);
  }
});

