import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("CV Scan Satellite captures a stationary map and preserves georeferencing on retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 900 });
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
