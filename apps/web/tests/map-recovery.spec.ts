import { expect, test } from "@playwright/test";
import fixtures from "./fixtures/ann-arbor-turns.json";
import {
  distance,
  type Coord,
  type Journey,
} from "../src/components/navigation/routes";

test.use({
  launchOptions: {
    channel: process.env.CI ? undefined : "chrome",
    args: ["--enable-unsafe-swiftshader"],
  },
});

test("restores the map style and active journey after WebGL context loss", async ({
  page,
}) => {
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
  const points = fixtures[0].points as Coord[];
  const offsets = [0];
  for (let i = 1; i < points.length; i++)
    offsets.push(offsets[i - 1] + distance(points[i - 1], points[i]));
  const journey: Journey = {
    points,
    offsets,
    turns: [{ begin_shape_index: 0, instruction: fixtures[0].street, time: 0 }],
    km: offsets.at(-1)! / 1000,
    seconds: 120,
  };
  await page.route("**/api/map/route?*", (route) =>
    route.fulfill({ json: { routes: [journey] } }),
  );

  await page.goto("/map");
  await page.getByRole("button", { name: "Navigate", exact: true }).click();
  await page.getByRole("button", { name: "Calculate route" }).click();
  await page.getByRole("button", { name: "Start 3D Navigation" }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const progress = page.getByRole("slider", { name: /Route progress/ });
  await progress.fill("350");
  await page.getByRole("button", { name: "Game Mode", exact: true }).click();
  await expect(page.getByRole("button", { name: "Scanner off" })).toBeVisible();
  await page.getByRole("button", { name: "Navigate", exact: true }).click();
  await expect(progress).toHaveValue("350");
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
  await page.getByRole("button", { name: "Switch to 2D" }).click();
  await context.evaluate((extension) => extension.restoreContext());
  await expect(page.getByText("Restoring the map renderer…")).toHaveCount(0);
  await expect(progress).toHaveValue("350");
  await expect(page.getByRole("combobox", { name: "Basemap" })).toHaveValue(
    "Dark",
  );
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(progress).not.toHaveValue("350");
  expect(errors).toEqual([]);
});
