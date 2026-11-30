import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import {
  TrafficNetwork,
  signalAspect,
} from "../src/features/realworld/traffic-network";

test("simulated signals allow one axis, with clearance before releasing the other", () => {
  expect(signalAspect(0, 1, 0)).toBe("green");
  expect(signalAspect(18, 1, 0)).toBe("amber");
  for (let t = 0; t < 96; t++) {
    expect([signalAspect(t, 1, 0), signalAspect(t, 0, 1)]).toContain("red");
  }
  expect(signalAspect(24, 0, 1)).toBe("green");
});

test("traffic follows directed road connections and never connects across a grade separation", () => {
  const network = new TrafficNetwork(
    [
      {
        drive: true,
        points: [
          [0, 0],
          [30, 0],
          [60, 0],
        ],
        oneway: 1,
        layer: 0,
        lanes: 2,
        width: 7,
      },
      {
        drive: true,
        points: [
          [60, 0],
          [60, 30],
        ],
        oneway: 1,
        layer: 1,
      },
      {
        drive: false,
        points: [
          [0, 4],
          [30, 4],
        ],
        kind: "footway",
      },
    ],
    [],
  );
  network.setDensity(2);
  expect(network.actors.some((a) => a.kind === "pedestrian")).toBe(true);
  const car = network.actors.find((a) => a.edge.drive && a.edge.a[0] === 0)!;
  expect(car).toBeTruthy();
  let last = car.x;
  for (let i = 0; i < 720; i++) {
    network.step(1 / 60);
    expect(car.x).toBeGreaterThanOrEqual(last);
    expect(car.z).toBeLessThanOrEqual(1.61);
    last = car.x;
  }
  expect(car.x).toBeGreaterThan(25);
  network.setDensity(0);
  expect(network.actors).toHaveLength(0);
});

test("control desk inspects mapped features, operates the drone and exports a recorded track", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/maps/realworld-simulation");
  const canvas = page.locator(".rw-world[data-ready=true]");
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: "Inspect objects" }).click();
  const inspector = page.getByRole("region", {
    name: "Mapped object inspector",
  });
  await inspector.getByRole("searchbox").fill("entrance");
  await inspector.getByRole("list").getByRole("button").first().click();
  await expect(inspector.getByText("License", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Exit inspection" }).click();
  await page.getByLabel("Weather", { exact: true }).selectOption("rain");
  await page.getByText("Population settings", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Moving vehicles", exact: true })
    .selectOption("2");
  await page.getByLabel("Simulated perception", { exact: true }).check();
  await page.getByRole("button", { name: "Drone", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Camera", exact: true })
    .selectOption("Pilot view");
  await expect(page.getByTitle("Change camera (C)")).toHaveText("Pilot view");
  await page.getByRole("button", { name: "Plot waypoints" }).click();
  await page
    .getByLabel("Add flight waypoint", { exact: true })
    .fill("-83.738,42.277");
  await page.getByLabel("Add flight waypoint", { exact: true }).press("Enter");
  await page
    .getByRole("button", { name: "-83.738,42.277", exact: true })
    .click();
  await page.getByRole("button", { name: "Fly plan" }).click();
  await page
    .getByRole("button", { name: "Pause simulation", exact: true })
    .click();
  await expect(page.locator(".rw-run-state")).toHaveText("Paused");
  await page.getByRole("button", { name: "Resume simulation" }).click();
  await page.getByText("Session recorder", { exact: true }).click();
  await page.getByRole("button", { name: "Record track", exact: true }).click();
  await canvas.focus();
  await page.keyboard.down("Space");
  await expect(page.locator(".rw-run-state")).toHaveText(/Flying|Taking off/);
  await page.keyboard.up("Space");
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Stop recording" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export GeoJSON" }).click();
  const file = await download;
  const data = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(data.features.length).toBeGreaterThan(1);
  expect(data.features[0].properties.source).toBe("SherpAI simulation");
  await page.getByRole("button", { name: "Replay on minimap" }).click();
  await expect
    .poll(() => page.getByLabel("Recorded sample").inputValue())
    .not.toBe("0");
  expect(errors).toEqual([]);
});

test("phone opens with a usable viewport and can reach flight and inspector controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/maps/realworld-simulation");
  await expect(page.locator(".rw-world[data-ready=true]")).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole("button", { name: "Show panel" })).toBeVisible();
  await page.getByRole("button", { name: "Drone", exact: true }).click();
  await page.getByRole("button", { name: "Show panel" }).click();
  await expect(
    page.getByRole("button", { name: "Plot waypoints" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Hide panel" }).click();
  await expect(page.getByRole("button", { name: "Show panel" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const clipped = await page
      .locator(".rw-top :is(button,a)")
      .evaluateAll((controls) =>
        controls
          .filter((control) => {
            const bounds = control.getBoundingClientRect();
            return (
              bounds.width &&
              (bounds.left < 0 || bounds.right > innerWidth + 0.5)
            );
          })
          .map((control) => control.textContent),
      );
    expect(clipped).toEqual([]);
  }
});

test("scenario shuttle dwells at a mapped stop and uses connected streets to reach a second stop", () => {
  const n = new TrafficNetwork(
    [
      {
        drive: true,
        oneway: 1,
        points: [
          [0, 0],
          [40, 0],
          [80, 0],
          [120, 0],
        ],
      },
    ],
    [
      { x: 0, z: 2, category: "bus stop" },
      { x: 80, z: 2, category: "bus stop" },
    ],
  );
  n.setDensity(1);
  const bus = n.actors.find((actor) => actor.shuttle)!;
  expect(bus).toBeDefined();
  for (let i = 0; i < 300; i++) n.step(1 / 60);
  expect(bus.x).toBe(0);
  for (let i = 0; i < 1800; i++) n.step(1 / 60);
  expect(bus.x).toBeCloseTo(80, 0);
});

test("a graphics context loss can rebuild the simulation in the same workspace", async ({
  page,
}) => {
  await page.goto("/maps/realworld-simulation");
  const ready = page.locator(".rw-world[data-ready=true]");
  await ready.waitFor({ timeout: 30000 });
  const previous = await ready.getAttribute("data-scene-center");
  await ready.evaluate((el) => {
    const gl = (el as HTMLCanvasElement).getContext("webgl2");
    const extension = gl?.getExtension("WEBGL_lose_context");
    if (!extension)
      throw Error("WebGL context-loss extension unavailable in test browser");
    extension.loseContext();
  });
  await page.getByRole("button", { name: "Rebuild scene" }).click();
  await expect(ready).toHaveAttribute("data-scene-center", previous!, {
    timeout: 30000,
  });
  await expect(page.locator(".rw-shell").getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Drive", exact: true }),
  ).toBeEnabled();
});

test("changing the inspector width presents a painted frame in the same resize cycle", async ({
  page,
}) => {
  await page.goto("/maps/realworld-simulation");
  await page.locator(".rw-world[data-ready=true]").waitFor({ timeout: 35000 });
  const painted = await page.evaluate(
    () =>
      new Promise<boolean>((resolve, reject) => {
        const canvas =
          document.querySelector<HTMLCanvasElement>("canvas.rw-world")!;
        const context = canvas.getContext("webgl2")!;
        const original = canvas.clientWidth;
        const timeout = setTimeout(() => {
          observer.disconnect();
          reject(new Error("Canvas did not resize"));
        }, 6000);
        const observer = new ResizeObserver(() => {
          if (canvas.clientWidth === original) return;
          observer.disconnect();
          clearTimeout(timeout);
          const pixel = new Uint8Array(4);
          const visible = [0.25, 0.5, 0.75].some((fraction) => {
            context.readPixels(
              Math.floor(context.drawingBufferWidth * fraction),
              Math.floor(context.drawingBufferHeight * 0.7),
              1,
              1,
              context.RGBA,
              context.UNSIGNED_BYTE,
              pixel,
            );
            return pixel[0] + pixel[1] + pixel[2] > 15;
          });
          resolve(visible);
        });
        observer.observe(canvas);
        document
          .querySelector<HTMLButtonElement>(
            'button[aria-expanded][aria-controls="scene-inspector"]',
          )!
          .click();
      }),
  );
  expect(painted).toBe(true);
});
