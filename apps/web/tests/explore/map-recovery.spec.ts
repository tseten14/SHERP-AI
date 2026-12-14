import { expect, test } from "@playwright/test";
test.use({
  launchOptions: {
    args: ["--enable-unsafe-swiftshader"],
  },
});

test("restores the map style after WebGL context loss", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://tiles.openfreemap.org/planet", (route) =>
    route.fulfill({
      json: {
        tilejson: "3.0.0",
        tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf"],
      },
    }),
  );
  await page.route("https://tiles.openfreemap.org/test/**", (route) =>
    route.fulfill({ body: "", contentType: "application/x-protobuf" }),
  );
  await page.goto("/map");
  await expect(page.getByRole("heading", { name: "Ann Arbor" })).toBeVisible();
  const map = page.locator(".nav-map canvas");
  const context = await map.evaluateHandle((canvas: HTMLCanvasElement) => {
    const extension = canvas
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context");
    if (!extension) throw Error("WebGL context restoration is unavailable");
    return extension;
  });
  await context.evaluate((extension) => extension.loseContext());
  await expect(page.getByText("Restoring the map renderer…")).toBeVisible();
  await page.getByRole("combobox", { name: "Basemap" }).selectOption("Dark");
  await page.getByRole("button", { name: "Switch to 3D" }).click();
  await context.evaluate((extension) => extension.restoreContext());
  await expect(page.getByText("Restoring the map renderer…")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Basemap" })).toHaveValue(
    "Dark",
  );
  await expect(page.getByRole("button", { name: "Switch to 2D" })).toBeVisible();
  expect(errors).toEqual([]);
});
