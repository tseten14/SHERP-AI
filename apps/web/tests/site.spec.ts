import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("the homepage and Work use the same linked project cards", async ({
  page,
}) => {
  const projectNames = [
    "Satellite scanning engine",
    "Ann Arbor footprint workflow",
    "Geotraffic AI",
    "SolarTrace",
  ];
  for (const path of ["/", "/work"]) {
    await page.goto(path);
    const gallery = page.locator(".project-gallery");
    await expect(gallery.locator(".project-feature")).toHaveCount(6);
    for (const name of projectNames) {
      const card = gallery.locator(".project-feature").filter({
        has: page.getByRole("link", { name, exact: true }),
      });
      await expect(card.locator(".project-plate")).toBeVisible();
    }
  }
  const solarCard = page.locator(".project-feature").filter({
    has: page.getByRole("link", { name: "SolarTrace", exact: true }),
  });
  const plate = solarCard.locator(".project-plate");
  await plate.scrollIntoViewIfNeeded();
  const area = (await plate.boundingBox())!;
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
  await expect(page).toHaveURL("/work/solartrace");
});

test("studio navigation gives way to workspace navigation on the map", async ({
  page,
}) => {
  await page.goto("/");
  const header = page.locator("body > .site-header");
  await expect(header).toBeVisible();
  await page.getByRole("link", { name: "Open Explore Map" }).click();
  await expect(page).toHaveURL("/map");
  await expect(header).toHaveCount(0);
  await page.getByText("Workspaces", { exact: true }).click();
  await page
    .getByRole("navigation", { name: "Project workspace" })
    .getByRole("link", { name: "SherpAI home" })
    .click();
  await expect(page).toHaveURL("/");
  await expect(header).toBeVisible();
});

test("visitor sees the offer, opens work, and finds the sources and limits", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "The spatial workbench." }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: /carved terrain model/ }),
  ).toBeVisible();
  const terrain = page.getByRole("radio", { name: "Terrain illustration" });
  await terrain.focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("radio", { name: "Reference only" }),
  ).toBeChecked();
  const map = page
    .locator(".atlas-plate")
    .getByRole("img", { name: /Illustrated map/ });
  await expect(map).toBeVisible();
  await expect(map.locator(".candidate-overlay")).toHaveCSS("opacity", "0");
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("radio", { name: "Show candidates" }),
  ).toBeChecked();
  await expect(map.locator(".candidate-overlay")).toHaveCSS("opacity", "1");
  await page
    .getByRole("link", { name: "Ann Arbor footprint workflow" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ann Arbor footprint workflow" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Limits" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ann Arbor workflow project record" }),
  ).toBeVisible();
});

test("keyboard comparison and candidate review produce a real sample export", async ({
  page,
}) => {
  await page.goto("/platform");
  const slider = page.getByRole("slider", { name: "Candidate layer reveal" });
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("63");
  await page
    .getByRole("combobox", { name: "Candidate", exact: true })
    .selectOption("C02");
  await page.getByRole("button", { name: "Accept outline" }).click();
  await expect(page.getByRole("status")).toContainText("Accepted in demo");
  await page.getByText("Preview review export").click();
  await expect(page.getByLabel("Sample CSV")).toContainText(
    "studio-footprints-v1,C02,synthetic,Accepted in demo",
  );
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download sample CSV" }).click();
  expect((await download).suggestedFilename()).toBe(
    "sherp-ai-sample-review.csv",
  );
  await page.getByRole("button", { name: "Reject outline" }).click();
  await expect(page.getByRole("status")).toContainText("Rejected in demo");
  await page.getByRole("button", { name: "Reset decision" }).click();
  await expect(page.getByRole("status")).toContainText("Pending");
});

test("case study route and social image use the canonical project entry", async ({
  page,
  request,
}) => {
  const redirect = await request.get("/work/geotraffic-ai", {
    maxRedirects: 0,
  });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers().location).toBe("/work/traffic-routing");
  await page.goto("/work/traffic-routing");
  await expect(page).toHaveTitle("Geotraffic AI | SherpAI");
  await expect(
    page.getByRole("heading", { name: "Geotraffic AI" }),
  ).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    /work\/traffic-routing\/opengraph-image/,
  );
  const image = await request.get("/work/traffic-routing/opengraph-image");
  expect(image.ok()).toBe(true);
  expect(image.headers()["content-type"]).toContain("image/png");
  expect((await request.get("/work/unpublished")).status()).toBe(404);
  expect(
    (await request.get("/work/unpublished/opengraph-image")).status(),
  ).toBe(404);
  await page.goto("/platform");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
});

for (const route of ["/", "/work/ann-arbor-footprints", "/platform"]) {
  test(`${route} has no automated accessibility violations`, async ({
    page,
  }) => {
    await page.goto(route);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(result.violations).toEqual([]);
  });
}

test("touch layout reflows and the candidate control is usable", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  try {
    await page.goto("/");
    await page.getByText("Show candidates", { exact: true }).tap();
    await expect(
      page.getByRole("radio", { name: "Show candidates" }),
    ).toBeChecked();
    await expect(page.locator(".atlas-plate .candidate-overlay")).toHaveCSS(
      "opacity",
      "1",
    );
    const scan = page.locator(".plate-scan");
    expect(
      await scan.evaluate(
        (el) => getComputedStyle(el, "::after").animationName,
      ),
    ).toBe("none");
    await page.goto("/platform");
    await page
      .getByRole("combobox", { name: "Candidate", exact: true })
      .selectOption("C03");
    await page.getByRole("button", { name: "Accept outline" }).tap();
    await expect(page.getByRole("status")).toContainText(
      "C03 · Accepted in demo",
    );
    await page.setViewportSize({ width: 320, height: 650 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  } finally {
    await page.close();
  }
});
