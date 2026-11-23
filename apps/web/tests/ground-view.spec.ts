import { expect, test } from "@playwright/test";

test.use({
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
  await expect(
    page.getByRole("button", { name: "Street view", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "3D ground view" }).click();
  await expect(page.getByText(/Road-snapped free drive/)).toBeVisible();
  const camera = page.getByRole("combobox", { name: "Camera", exact: true });
  await expect(camera).toHaveValue("Chase");
  await camera.selectOption("Hood");
  await camera.selectOption("Orbit");
  await camera.selectOption("Chase");
  await expect(
    page.getByRole("button", { name: "Reverse", exact: true }),
  ).toBeVisible();
  await page.keyboard.down("ArrowUp");
  await page.keyboard.up("ArrowUp");
  await expect(
    page.getByRole("button", { name: /photo street view/i }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Return to map" }).click();
  await expect(
    page.getByRole("button", { name: "3D ground view" }),
  ).toBeVisible();
});
