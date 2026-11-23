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
      response.url().endsWith("/map") && response.request().isNavigationRequest(),
  );
  await page.getByRole("link", { name: "MAP · Ann Arbor" }).click();
  await mapDocument;
  const map = page.locator(".nav-map canvas");
  await expect(map).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Street view", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "3D ground view" }).click();
  await expect(page.getByText(/3D ground simulation/)).toBeVisible();
  await page.getByRole("button", { name: "Move forward" }).click();
  await page.getByRole("button", { name: "Move back" }).click();
  await expect(page.getByRole("button", { name: /photo street view/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Return to map" }).click();
  await expect(page.getByRole("button", { name: "3D ground view" })).toBeVisible();
});
