import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { chooseSceneRadius } from "../fixtures/scene-radius";
import { frame } from "../../src/features/realworld/geo";
import {
  TrafficNetwork,
  signalAspect,
} from "../../src/features/realworld/traffic-network";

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

test("control desk inspects mapped features, plans a route and exports a recorded track", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 250);
  const canvas = page.locator(".rw-world[data-ready=true]");
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("button", { name: "Ann Arbor Offline" })).toBeInViewport();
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
  await expect(page.getByRole("combobox", { name: "Player vehicle" })).toBeVisible();
  await expect(page.getByLabel("Destination", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Pause simulation", exact: true })
    .click();
  await expect(page.locator(".rw-run-state")).toHaveText("Paused");
  await page.getByRole("button", { name: "Resume simulation" }).click();
  await page.getByText("Session recorder", { exact: true }).click();
  await page.getByRole("button", { name: "Record track", exact: true }).click();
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

test("recorded positions and daylight follow 8× playback and freeze on pause", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  const local = frame([-83.743153, 42.27467]);
  const length = 500;
  const points = [local.toGeo(0, 0), local.toGeo(0, -length)];
  // An empty inventory triggers the live tile fallback. Keep this clock and
  // recorder check on a single mapped road, independent of tile availability.
  await page.context().route("**/api/realworld/world?*", (route) =>
    route.fulfill({
      json: {
        source: "ann-arbor-archive",
        truncated: false,
        features: [
          {
            type: "Feature",
            properties: {
              id: "recorder-test-road",
              source: "fixture",
              class: "ground",
              subclass: "secondary",
              drive: true,
            },
            geometry: { type: "LineString", coordinates: points },
          },
        ],
      },
    }),
  );
  await page.context().route("**/api/realworld/tiles/dem/**", (route) =>
    route.abort(),
  );
  await page.context().route("**/realworld/elevation-v1/**", (route) =>
    route.abort(),
  );
  await page.route("**/api/realworld/transit", (route) => route.abort());
  await page.route("**/api/map/route?*", (route) =>
    route.fulfill({
      json: {
        routes: [
          {
            points,
            offsets: [0, length],
            km: length / 1000,
            seconds: 50,
            turns: [],
          },
        ],
      },
    }),
  );
  await page.goto("/maps/realworld-simulation");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const canvas = page.locator("canvas.rw-world");
  const recorder = page.locator("details").filter({
    has: page.getByText("Session recorder", { exact: true }),
  });
  const elapsed = async () =>
    Number((await canvas.getAttribute("data-simulation-seconds")) ?? NaN);
  const time = page.getByLabel("Time of day", { exact: true });
  await button("Pause simulation").click();
  await expect(
    page.getByRole("region", { name: "Scene location" }).getByText(
      "1 road & path segments",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(canvas).toHaveAttribute("data-simulation-seconds", /\d/);
  await button("Calculate route").click({ timeout: 30_000 });
  await page.getByLabel("Playback speed").selectOption("8");
  await button("Start route").click();
  await page.getByLabel(/Advance daylight/).check();
  await recorder.locator("summary").click();
  await recorder
    .getByRole("button", { name: "Record track", exact: true })
    .click();
  const stop = recorder.getByRole("button", {
    name: "Stop recording",
    exact: true,
  });
  await expect(stop).toBeVisible();
  // Hold both pauses across multiple HUD refreshes, including a full solar tick.
  await page.waitForTimeout(600);
  const start = await elapsed();
  const hour = Number(await time.inputValue());
  await button("Resume simulation").click();
  await expect.poll(elapsed, { timeout: 15_000 }).toBeGreaterThan(start + 10);
  await button("Pause simulation").click();
  await expect(button("Resume simulation")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.waitForTimeout(1250);
  const delta = (await elapsed()) - start;
  const solarMinutes = ((Number(await time.inputValue()) - hour + 24) % 24) * 60;
  // The paused HUD can still shift the scrollable rail while it refreshes.
  await stop.press("Enter");
  await expect(
    recorder.getByRole("button", { name: "Record new track", exact: true }),
  ).toBeVisible();
  const exportTrack = recorder.getByRole("button", {
    name: "Export GeoJSON",
    exact: true,
  });
  await expect(exportTrack).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 10_000 }),
    exportTrack.press("Enter"),
  ]);
  const data = JSON.parse(await readFile((await file.path())!, "utf8"));
  const times = data.features.map(
    (feature: { properties: { time_s: number } }) => feature.properties.time_s,
  );
  expect(times.length).toBeGreaterThan(1);
  expect(data.features.at(-1).geometry.coordinates).not.toEqual(
    data.features[0].geometry.coordinates,
  );
  expect(times[0]).toBe(0);
  for (let i = 1; i < times.length; i++)
    expect(times[i]).toBeGreaterThan(times[i - 1]);
  expect(times.at(-1)).toBeCloseTo(delta, 4);
  expect(Math.abs(solarMinutes - delta)).toBeLessThan(1.5);
});

test("phone opens with a usable viewport and can reach the route planner", async ({
  page,
}) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  await page.goto("/maps/realworld-simulation");
  await expect(page.getByRole("button", { name: "Show panel" })).toBeVisible();
  await page.getByRole("button", { name: "Show panel" }).click();
  await chooseSceneRadius(page, 250);
  await expect(page.locator(".rw-world[data-ready=true]")).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole("button", { name: "Ann Arbor Offline" })).toBeInViewport();
  await expect(page.getByLabel("Destination", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Player vehicle" })).toBeVisible();
  await page.getByRole("button", { name: "Hide panel" }).click();
  await expect(page.getByRole("button", { name: "Show panel" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const attribution = await page.locator(".rw-attribution").boundingBox();
    const population = await page.locator(".rw-population-readout").boundingBox();
    if (population && attribution)
      expect(population.x + population.width).toBeLessThanOrEqual(attribution.x);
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
  // Two independent 30 s loads plus the real context loss and UI actions.
  // Keep both phase deadlines even on a software-rendered CI host.
  test.setTimeout(75_000);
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
  await expect(page.getByRole("combobox", { name: "Rendering profile" })).toHaveValue("Low");
  await expect(ready).toHaveAttribute("data-scene-center", previous!, {
    timeout: 30000,
  });
  await expect(page.locator(".rw-shell").getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Player vehicle" })).toBeEnabled();
});

test("a worker failure can rebuild the driving scene with a fresh worker", async ({
  page,
}) => {
  test.setTimeout(45_000);
  await page.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage;
    // Strict Mode may dispose a probe worker before its first event fires.
    const terminate = Worker.prototype.terminate;
    const terminated = new WeakSet<Worker>();
    Worker.prototype.terminate = function () {
      terminated.add(this);
      terminate.call(this);
    };
    let discarded = false;
    Worker.prototype.postMessage = function (message, transfer = []) {
      if (!discarded && Array.isArray(message?.center) && message?.radius) {
        queueMicrotask(() => {
          if (terminated.has(this)) return;
          discarded = true;
          this.dispatchEvent(new ErrorEvent("error"));
        });
        return;
      }
      return Reflect.apply(postMessage, this, [message, transfer]);
    };
  });
  await page.goto("/maps/realworld-simulation");
  const alert = page.locator(".rw-shell").getByRole("alert");
  await expect(alert).toContainText(/world generation .*stopped/i);
  const rebuild = alert.getByRole("button", { name: "Rebuild scene" });
  await expect(rebuild).toBeVisible();
  await rebuild.click();
  await expect(page.locator(".rw-world")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  await expect(alert).toHaveCount(0);
});

test("vehicle audio can be canceled and reenabled while its first start is pending", async ({
  page,
}) => {
  test.setTimeout(75_000);
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Low");
    const resume = AudioContext.prototype.resume;
    const close = AudioContext.prototype.close;
    let starts = 0;
    let closes = 0;
    AudioContext.prototype.close = function () {
      document.documentElement.dataset.vehicleAudioCloses = String(++closes);
      return close.call(this);
    };
    AudioContext.prototype.resume = function () {
      document.documentElement.dataset.vehicleAudioStarts = String(++starts);
      if (starts > 1) return resume.call(this);
      return new Promise<void>((_, reject) => {
        addEventListener(
          "rejectFirstAudioStart",
          () => reject(new Error("First audio start was canceled")),
          { once: true },
        );
      });
    };
  });
  await page.goto("/maps/realworld-simulation");
  await chooseSceneRadius(page, 250);
  await expect(page.locator(".rw-world")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  const audio = page.getByRole("checkbox", { name: "Vehicle audio" });
  await audio.check();
  await audio.uncheck();
  await audio.check();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-vehicle-audio-starts", "2");
  await page.evaluate(() => dispatchEvent(new Event("rejectFirstAudioStart")));
  await expect(audio).toBeChecked();
  await expect(
    page.getByText("Audio is unavailable on this device."),
  ).toHaveCount(0);
  await audio.uncheck();
  await expect(html).toHaveAttribute("data-vehicle-audio-closes", "2");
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
