import { randomUUID } from "node:crypto";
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
    await expect(gallery.locator(".project-feature")).toHaveCount(7);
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

test("the site header appears only on the homepage", async ({ page }) => {
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await expect(navigation).toBeVisible();
  await navigation.getByRole("link", { name: "Work", exact: true }).click();
  await expect(page).toHaveURL("/work");
  await expect(navigation).toHaveCount(0);
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "SHERP-AI home" })
    .click();
  await expect(page).toHaveURL("/");
  await expect(navigation).toBeVisible();
});

test("visitor sees the offer, opens work, and finds the sources and limits", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Better maps start with evidence." }),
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
    .getByRole("link", { name: "Building-footprint gap review" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Building-footprint gap review" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Limits" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Microsoft US Building Footprints" }),
  ).toHaveAttribute("href", /github.com\/microsoft/);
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

test("test-mode inquiry fails, preserves fields and retries with the same key", async ({
  page,
}) => {
  await page.goto("/contact");
  await expect(
    page.getByText("Local test mode", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("Your name").fill("Test Reviewer");
  await page.getByLabel("Reply email").fill("retry@example.test");
  const context = page.getByLabel(/What are you trying/);
  await context.fill(
    "Review candidate footprints against our reference layer.",
  );
  const keys: (string | undefined)[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/inquiries"))
      keys.push(request.headers()["idempotency-key"]);
  });

  const failure = page.waitForResponse((response) =>
    response.url().endsWith("/api/inquiries"),
  );
  await page.getByRole("button", { name: "Send pilot inquiry" }).click();
  expect((await failure).status()).toBe(502);
  await expect(page.locator("form").getByRole("alert")).toContainText(
    "could not confirm acceptance",
  );
  await expect(context).toHaveValue(
    "Review candidate footprints against our reference layer.",
  );
  const success = page.waitForResponse((response) =>
    response.url().endsWith("/api/inquiries"),
  );
  await page.getByRole("button", { name: "Retry inquiry" }).click();
  expect((await success).status()).toBe(202);
  await expect(page.getByRole("status")).toContainText(
    "The test adapter accepted your inquiry. No email was sent.",
  );
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});

test("server enforces content type, origin, request key, size and validation", async ({
  request,
  baseURL,
}) => {
  const headers = {
    origin: baseURL!,
    "idempotency-key": randomUUID(),
    "content-type": "application/json",
  };
  const valid = {
    name: "Reviewer",
    email: "reviewer@example.test",
    context: "Pilot planning",
    website: "",
  };
  const post = (data: Buffer | object, variant: Partial<typeof headers> = {}) =>
    request.post("/api/inquiries", {
      data,
      headers: { ...headers, ...variant },
    });
  expect(
    (await post(valid, { origin: "https://other.example" })).status(),
  ).toBe(403);
  expect((await post(valid, { "content-type": "text/plain" })).status()).toBe(
    415,
  );
  expect((await post(valid, { "idempotency-key": "bad" })).status()).toBe(400);
  expect((await post(Buffer.from("{broken json"))).status()).toBe(400);
  expect((await post({ ...valid, context: "x".repeat(13000) })).status()).toBe(
    413,
  );
  expect((await post({ ...valid, email: "incorrect" })).status()).toBe(422);
  expect((await post({ ...valid, website: "filled" })).status()).toBe(422);
  const response = await post(valid);
  expect(response.status()).toBe(202);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(await response.json()).toMatchObject({
    mode: "test",
    requestId: expect.any(String),
  });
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
  await expect(page).toHaveTitle("Geotraffic AI | SHERP-AI");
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

for (const route of [
  "/",
  "/work/molokai-footprints",
  "/platform",
  "/contact",
]) {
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
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Preview" })
      .tap();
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
