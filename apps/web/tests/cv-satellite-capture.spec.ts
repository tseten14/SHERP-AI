import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("CV Scan Satellite captures a stationary map and preserves georeferencing on retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.addInitScript(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...options) {
      const sample = document.createElement("canvas");
      sample.width = sample.height = 24;
      const context = sample.getContext("2d")!;
      context.drawImage(this, 0, 0, 24, 24);
      const rgba = context.getImageData(0, 0, 24, 24).data;
      const colors = new Set<string>();
      for (let i = 0; i < rgba.length; i += 4)
        colors.add([rgba[i], rgba[i + 1], rgba[i + 2]].join(","));
      document.documentElement.dataset.captureColors = String(colors.size);
      return encode.call(this, callback, ...options);
    };
  });
  const raster =
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#626f43"/><rect x="24" y="24" width="66" height="90" fill="#d1c7a9"/></svg>';
  await page.route("https://mt1.google.com/vt/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: raster,
    }),
  );
  await page.goto("/tools/cv-scan-satellite");
  const iframe = page.locator('iframe[title="CV Scan Satellite"]');
  const source = await iframe
    .getAttribute("src", { timeout: 15_000 })
    .catch(() => null);
  test.skip(
    !source?.startsWith("/local-tools/"),
    "Requires the local companion gateway",
  );

  const scanner = iframe.contentFrame();
  await page.setViewportSize({ width: 390, height: 844 });
  const zoom = scanner.locator(".leaflet-control-zoom");
  await expect(zoom).toBeVisible();
  const dock = await scanner
    .locator('[aria-label="Screenshot input"]')
    .boundingBox();
  const controls = await zoom.boundingBox();
  expect(dock!.x).toBeGreaterThan(controls!.x + controls!.width);
  await page.setViewportSize({ width: 1360, height: 900 });
  await expect(
    scanner.getByRole("button", { name: "SMP U-Net" }),
  ).toBeDisabled();
  await scanner.getByRole("button", { name: "Satellite", exact: true }).click();
  await expect(
    scanner.locator(
      'img.leaflet-tile[src*="mt1.google.com"]:not(.leaflet-tile-loaded)',
    ),
  ).toHaveCount(0);
  await expect(
    scanner.locator('img.leaflet-tile-loaded[src*="mt1.google.com"]').first(),
  ).toBeVisible();

  let attempts = 0;
  await page.route(
    "**/local-tools/cv-scan-satellite/api/detect?*",
    async (route) => {
      expect(new URL(route.request().url()).searchParams.get("mode")).toBe(
        "satellite",
      );
      attempts++;
      if (attempts === 1) {
        await route.fulfill({
          status: 503,
          json: { detail: "Model temporarily unavailable." },
        });
        return;
      }
      await route.fulfill({
        json: {
          engine: "sam3",
          image_width: 640,
          image_height: 480,
          processing_time_s: 0.01,
          detections: [
            {
              id: "roof-1",
              label: "building",
              confidence: 0.85,
              bbox: { xmin: 280, ymin: 200, xmax: 360, ymax: 260 },
              polygon: [
                [280, 200],
                [360, 200],
                [360, 260],
                [280, 260],
              ],
            },
          ],
        },
      });
    },
  );

  await scanner.getByRole("button", { name: "Scan Map", exact: true }).click();
  await expect(scanner.getByText("Model temporarily unavailable.")).toBeVisible(
    { timeout: 20_000 },
  );
  const colors = await scanner
    .locator("html")
    .getAttribute("data-capture-colors");
  expect(Number(colors)).toBeGreaterThan(1);
  await scanner.getByRole("button", { name: "Try again", exact: true }).click();
  const points = scanner.getByRole("button", { name: "WGS84 points" });
  await expect(points).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    points.click(),
  ]);
  const file = await download.path();
  expect(file).toBeTruthy();
  const data = JSON.parse(await readFile(file!, "utf8"));
  expect(data.features).toHaveLength(1);
  const [longitude, latitude] = data.features[0].geometry.coordinates;
  expect(longitude).toBeCloseTo(-83.74, 1);
  expect(latitude).toBeCloseTo(42.28, 1);
  expect(attempts).toBe(2);
});

test("dated imagery loads when opened during a map zoom animation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const raster = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#626f43";
    context.fillRect(0, 0, 256, 256);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.route("https://gibs.earthdata.nasa.gov/**", (route) => {
    const date = new URL(route.request().url()).pathname.match(/\/default\/([^/]+)\//)?.[1] ?? "";
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers": "layer-time-actual",
      "Layer-Time-Actual": date,
    };
    return date === "2024-06-20"
      ? route.fulfill({ status: 404, headers })
      : route.fulfill({ contentType: "image/png", headers, body: Buffer.from(raster, "base64") });
  });
  await page.goto("/tools/cv-scan-satellite");
  const iframe = page.locator('iframe[title="CV Scan Satellite"]');
  const source = await iframe.getAttribute("src", { timeout: 15_000 }).catch(() => null);
  test.skip(!source?.startsWith("/local-tools/"), "Requires the local companion gateway");

  const scanner = iframe.contentFrame();
  await scanner.getByRole("button", { name: "Satellite", exact: true }).click();
  await scanner.getByRole("button", { name: "Zoom in" }).click();
  await expect(scanner.locator(".leaflet-map-pane")).toHaveClass(/leaflet-zoom-anim/);
  await scanner.getByRole("button", { name: "Compare dates" }).click();
  const comparison = scanner.getByRole("region", { name: "Imagery comparison" });
  await comparison.getByLabel("Before date (UTC)").fill("2024-06-15");
  await comparison.getByLabel("After date (UTC)").fill("2024-06-20");
  await expect(comparison.getByRole("status")).toContainText("2024-06-15 · Dated imagery loaded.");
  await expect(scanner.getByRole("button", { name: "Scan Map" })).toBeDisabled();
  await comparison.getByRole("button", { name: "Show after" }).click();
  await expect(comparison.getByRole("status")).toContainText("2024-06-20 · Imagery unavailable");
  await comparison.getByLabel("Before date (UTC)").fill("2024-06-22");
  await expect(comparison.getByRole("status")).toHaveText("Choose two valid dates with Before earlier than After.");
});
