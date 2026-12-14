import { expect, test } from "@playwright/test";

test("World Simulation auto resolution responds to sustained load and recovers at 60 Hz", async ({ page }) => {
  // Use the shipped modules with synthetic frame times, independent of the test GPU.
  await page.route("**/gaming-simulation/js/main.js", route =>
    route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.goto("/gaming-simulation/index.html");
  const result = await page.evaluate(async () => {
    const modulePath = "/gaming-simulation/js/rendering.js";
    const { RenderQuality, isSoftwareRenderer } = await import(modulePath);
    let ratio = 1;
    const renderer = {
      getPixelRatio: () => ratio,
      setPixelRatio: (value: number) => { ratio = value; },
    };
    let quality = new RenderQuality(renderer);
    const run = (fps: number, duration: number) => {
      for (let frame = 0; frame < fps * duration; frame++) quality.update(1 / fps, true);
      return ratio;
    };
    const start = ratio;
    run(60, 1);
    quality.update(0.2, true);
    const isolated = run(60, 2);
    const stressed = run(48, 2);
    const floor = run(25, 9);
    quality.update(10, false);
    const resumed = run(60, 1);
    const recovered = run(60, 12);
    quality.setMode("native");
    const native = ratio;
    const fixed = run(25, 6);
    const detect = (name: string) => isSoftwareRenderer({ getExtension: () => null, getParameter: () => name });
    const drivers = ["ANGLE (SwiftShader Device)", "llvmpipe", "Apple GPU", "WebKit WebGL"].map(detect);
    quality = new RenderQuality(renderer, false, drivers[0]);
    quality.setMode("auto");
    const cpuStart = ratio;
    const cpuRecovery = run(60, 35);
    const cpuFloor = run(25, 6);
    quality.setMode("native");
    const cpuNative = run(25, 6);
    return { start, isolated, stressed, floor, resumed, recovered, native, fixed, drivers,
      cpuStart, cpuRecovery, cpuFloor, cpuNative };
  });
  expect(result.isolated).toBe(result.start);
  expect(result.stressed).toBeLessThan(result.start);
  expect(result.floor).toBe(0.75);
  expect(result.resumed).toBe(result.floor);
  expect(result.recovered).toBeGreaterThan(result.floor);
  expect(result.fixed).toBe(result.native);
  expect(result.drivers).toEqual([true, true, false, false]);
  expect([result.cpuStart, result.cpuRecovery, result.cpuFloor]).toEqual([0.5, 0.75, 0.5]);
  expect(result.cpuNative).toBe(result.native);
});

test("World Simulation offers recovery if the renderer fails to load", async ({ page }) => {
  await page.route("https://unpkg.com/**", (route) => route.abort());
  await page.route("**/gaming-simulation/js/main.js", (route) => route.abort());
  await page.goto("/gaming-simulation/index.html");
  await expect(page.getByText(/The 3D engine could not start/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload scene" })).toBeVisible();
});

test("a local walk works without third-party services, including camera, sunlight and driving", async ({ page }) => {
  test.setTimeout(100_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /THREE|shader/i.test(message.text())) errors.push(message.text());
  });
  await page.setViewportSize({ width: 820, height: 580 });
  await page.route(/^https:\/\//, (route) => route.abort());
  // A short block with a nonnumeric building ID, independent of the optional city archive.
  await page.route("**/api/realworld/world?*", (route) => route.fulfill({
    json: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            class: "ground", subclass: "residential", id: "way/main", drive: true, name: "Campus Street",
            tags: JSON.stringify({ lanes: "2", oneway: "yes" }),
          },
          geometry: { type: "LineString", coordinates: [[-83.743, 42.279], [-83.74, 42.279]] },
        },
        {
          type: "Feature",
          properties: {
            class: "buildings", subclass: "apartments", id: "way/home", height_m: 12,
            tags: JSON.stringify({ "building:levels": "3" }),
          },
          geometry: { type: "Polygon", coordinates: [[
            [-83.741, 42.2791], [-83.7408, 42.2791], [-83.7408, 42.2793],
            [-83.741, 42.2793], [-83.741, 42.2791],
          ]] },
        },
        {
          type: "Feature",
          properties: { class: "buildings", subclass: "tower", id: "osm/way/193357102", height_m: 65 },
          geometry: { type: "Polygon", coordinates: [[
            [-83.738794774, 42.279385582], [-83.738633841, 42.279385582],
            [-83.738633841, 42.279506636], [-83.738794774, 42.279506636],
            [-83.738794774, 42.279385582],
          ]] },
        },
      ],
    },
  }));
  await page.goto("/gaming-simulation/index.html?test=software&globe");
  await expect(page.locator("#map-notice")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => {
    const { game } = window as typeof window & {
      game?: { globe: { map: { queryRenderedFeatures(): unknown[] } } };
    };
    return game?.globe.map.queryRenderedFeatures().length ?? 0;
  }), { timeout: 12_000 }).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Ann Arbor/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true", { timeout: 35_000 });
  await expect(page.locator("#where")).toContainText("Campus Street", { timeout: 10_000 });
  const tower = await page.evaluate(() => {
    const { game } = window as typeof window & {
      game: { scene: { getObjectByName(name: string): { geometry: { attributes: { uv: { count: number } } } } } };
    };
    return game.scene.getObjectByName("campusPhoto")?.geometry.attributes.uv.count;
  });
  expect(tower).toBeGreaterThan(0);
  const inventory = await page.evaluate(async () => {
    type Chunk = {
      roads: { n: string; lanes: { fwd: number; back: number } }[];
      buildings: { type: string; tagLevels: number }[];
    };
    const { game } = window as typeof window & { game: {
      world: { chunks: Map<string, Chunk> };
      renderer: { domElement: HTMLCanvasElement; info: { render: { triangles: number } } };
    } };
    const chunks = [...game.world.chunks.values()];
    const road = chunks.flatMap(c => c.roads).find(r => r.n === "Campus Street");
    const home = chunks.flatMap(c => c.buildings).find(b => b.type === "apartments");
    const modulePath = "/gaming-simulation/js/vehicles.js";
    const { loadCars, parkedCarMesh } = await import(modulePath);
    const fleet = await loadCars();
    const base = fleet.get("suv"), luxury = fleet.get("suv-luxury");
    return {
      // Real WebGL draw with the full-size HUD, even on a CPU-only runner.
      rendered: game.renderer.info.render.triangles > 0,
      scaled: game.renderer.domElement.width <= innerWidth * 0.75,
      forward: road?.lanes.fwd, reverse: road?.lanes.back, floors: home?.tagLevels,
      sharedBody: base.body === luxury.body,
      sharedBatch: parkedCarMesh("suv").geometry === parkedCarMesh("suv-luxury").geometry,
      distinctPaint: !base.material.color.equals(luxury.material.color),
    };
  });
  expect(inventory).toEqual({
    rendered: true, scaled: true,
    forward: 2, reverse: 0, floors: 3,
    sharedBody: true, sharedBatch: true, distinctPaint: true,
  });
  const modes = page.getByRole("navigation", { name: "Exploration modes" });
  await expect(modes.getByRole("button")).toHaveText(["Car", "On foot", "Drone"]);
  await page.keyboard.press("x");
  await expect(page.locator("html")).toHaveAttribute("data-travel", "foot");
  await expect(page.getByText(/first person/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Time and weather" }).click();
  const slider = page.getByRole("slider", { name: "Local time of day" });
  await slider.fill("1245");
  await page.locator("#sky-weather").getByText("Rain", { exact: true }).click();
  await expect(page.locator("#conditions-text")).toContainText("8:45 PM · Rain", { timeout: 10_000 });
  await expect(page.locator("#sun-path")).toHaveAttribute("d", /^M0 /);
  await page.getByRole("button", { name: "Play day" }).click();
  await expect(slider).not.toHaveValue("1245", { timeout: 10_000 });
  await page.getByRole("button", { name: "Pause day" }).click();
  await page.locator("#sky-presets").getByText("Day", { exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#sky-panel")).toBeHidden();
  await modes.getByRole("button", { name: "Car" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-travel", "car");
  await expect(page.locator("body")).toHaveClass(/driving/);
  const car = await page.evaluate(() => {
    const { game } = window as typeof window & {
      game: { player: { vehicle: { body: { material: { name: string } }, wheels: { radius: number }[] } } };
    };
    const { body, wheels } = game.player.vehicle;
    return { paint: body.material.name, tires: wheels.filter(w => w.radius > 0).length };
  });
  expect(car).toEqual({ paint: "paint", tires: 4 });
  await modes.getByRole("button", { name: "Drone" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-travel", "drone");
  await modes.getByRole("button", { name: "On foot" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-travel", "foot");
  // Leave the initial full-detail ring. A paused stream must resume with
  // the frame loop and finish the new neighborhood on a stationary camera.
  await page.evaluate(() => {
    const { game } = window as typeof window & { game: { teleport(x: number, z: number): void } };
    game.teleport(800, 0);
  });
  await page.keyboard.press("g");
  await expect(page.locator("body")).toHaveAttribute("data-mode", "globe");
  await page.evaluate(() => {
    const { game } = window as typeof window & { game: { openMap(open: boolean): void } };
    game.openMap(false);
  });
  await expect.poll(() => page.evaluate(() => {
    type Chunk = {
      state: string;
      rect: { minX: number; maxX: number; minZ: number; maxZ: number };
    };
    const { game } = window as typeof window & { game: { chunks: { chunks: Map<string, Chunk> } } };
    return [...game.chunks.chunks.values()].find(({ rect }) =>
      rect.minX <= 800 && rect.maxX > 800 && rect.minZ <= 0 && rect.maxZ > 0,
    )?.state;
  }), { timeout: 20_000 }).toBe("full");
  expect(errors).toEqual([]);
});

test("an unavailable remote scene offers a working local fallback", async ({ page }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.goto("/gaming-simulation/index.html?test&at=48.8541,2.3488");
  await expect(page.getByText(/Unable to load the nearby streets/)).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("button", { name: "Reload scene" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Explore Ann Arbor" })).toBeVisible();
  await page.getByRole("button", { name: "Explore Davis" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true", { timeout: 35_000 });
  await expect(page.getByRole("button", { name: "Time and weather" })).toBeInViewport();
});
