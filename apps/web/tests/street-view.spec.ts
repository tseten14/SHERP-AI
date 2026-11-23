import { expect, test } from "@playwright/test";

test.use({
  launchOptions: {
    channel: process.env.CI ? undefined : "chrome",
    args: ["--enable-unsafe-swiftshader"],
  },
});

const api = "https://api.kartaview.org/1.0/list/nearby-photos/";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("https://graph.mapillary.com/images?*", (entry) =>
    entry.fulfill({ json: { data: [] } }),
  );
});

test("opens a street photo, steps to its next frame and returns to the map", async ({
  page,
}) => {
  const frames = [0, 1].map((index) => ({
    id: String(index + 1),
    sequence_id: "123",
    sequence_index: String(index),
    lat: String(42.27695 + index * 0.0001),
    lng: "-83.73825",
    name: `storage1/files/photo/test/photo-${index}.jpg`,
    projection: "PLANE",
    shot_date: "2025-01-01",
    heading: "0",
  }));
  await page.route(api, (entry) =>
    entry.fulfill({
      json: { status: { apiCode: 600 }, currentPageItems: frames },
    }),
  );
  await page.route("https://cdn.kartaview.org/**", (entry) =>
    entry.fulfill({ contentType: "image/png", body: png }),
  );
  await page.goto("/");
  const mapDocument = page.waitForResponse(
    (response) =>
      response.url().endsWith("/map") && response.request().isNavigationRequest(),
  );
  await page.getByRole("link", { name: "MAP · Ann Arbor" }).click();
  await mapDocument;
  await page.getByRole("button", { name: "Street view", exact: true }).click();
  const photo = page.getByRole("img", {
    name: "Street-level photograph from KartaView",
  });
  await expect(photo).toBeVisible();
  await expect(page.locator(".nav-body")).toHaveClass(/showing-photo/);
  const first = await photo.getAttribute("src");
  await page.getByRole("button", { name: "Next photo" }).click();
  await expect(photo).not.toHaveAttribute("src", first!);
  await expect(
    page.getByRole("button", { name: "Previous photo" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Exit Street View" }).click();
  await expect(
    page.getByRole("button", { name: "Street view", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".nav-body")).not.toHaveClass(/showing-photo/);
});

test("keeps the full map visible when no photos are found", async ({
  page,
}) => {
  await page.route(api, (entry) =>
    entry.fulfill({ json: { status: { apiCode: 600 }, currentPageItems: [] } }),
  );
  await page.goto("/map");
  const map = page.locator(".nav-map");
  await expect(map.locator("canvas")).toBeVisible();
  const width = (await map.boundingBox())!.width;
  await page.getByRole("button", { name: "Street view", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "No street photos found" }),
  ).toBeVisible();
  await expect(page.locator(".street-image")).toBeHidden();
  expect((await map.boundingBox())!.width).toBe(width);
  await page.getByRole("button", { name: "3D ground view" }).click();
  await expect(
    page.getByRole("button", { name: "Move forward" }),
  ).toBeVisible();
});
