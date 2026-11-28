import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 1512, height: 763 },
  deviceScaleFactor: 2,
  launchOptions: {
    channel: process.env.CI ? undefined : "chrome",
    args: ["--enable-unsafe-swiftshader"],
  },
});

test("opens simulated ground view from the homepage MAP card", async ({
  page,
}) => {
  await page.goto("/");
  const mapDocument = page.waitForResponse(
    (response) =>
      response.url().endsWith("/map") &&
      response.request().isNavigationRequest(),
  );
  await page.getByRole("link", { name: "MAP · Ann Arbor" }).click();
  await mapDocument;
  const map = page.locator(".nav-map canvas");
  await expect(map).toBeVisible();
  const canvasPixels = () =>
    map.evaluate((canvas: HTMLCanvasElement) => canvas.width * canvas.height);
  const explorePixels = await canvasPixels();
  await expect(
    page.getByRole("button", { name: "Street view", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "3D ground view" }).click();
  await expect(page.getByText(/Road-snapped free drive/)).toBeVisible();
  await expect(page.getByText(/· 0 km\/h/)).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Simulated detection" })
      .locator("li")
      .first(),
  ).toBeVisible();
  await expect.poll(canvasPixels).toBeLessThanOrEqual(1_600_000);
  await expect.poll(canvasPixels).toBeLessThan(explorePixels);
  const camera = page.getByRole("combobox", { name: "Camera", exact: true });
  await expect(camera).toHaveValue("Chase");
  await camera.selectOption("Hood");
  await camera.selectOption("Orbit");
  await camera.selectOption("Chase");
  await camera.blur();
  await expect(
    page.getByRole("button", { name: "Reverse", exact: true }),
  ).toBeVisible();
  await page.keyboard.down("ArrowUp");
  await expect(page.getByText(/· [1-9]\d* km\/h/)).toBeVisible();
  await page.keyboard.up("ArrowUp");
  await expect(
    page.getByRole("button", { name: /photo street view/i }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Return to map" }).click();
  await expect(
    page.getByRole("button", { name: "3D ground view" }),
  ).toBeVisible();
  await expect.poll(canvasPixels).toBe(explorePixels);
});
