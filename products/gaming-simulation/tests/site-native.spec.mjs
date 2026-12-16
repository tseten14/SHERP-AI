import { expect, test } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const scratch = process.env.SHERPAI_GAME_DATA;
// Only the runner supplies a private, disposable copy of the catalog.
if (
  !scratch ||
  !process.env.SHERPAI_NATIVE_QA ||
  readFileSync(join(scratch, ".qa-run"), "utf8") !==
    process.env.SHERPAI_NATIVE_QA
) {
  throw new Error("Run tests/site_native.py under the network-denial policy.");
}
const api = "/api/gaming-simulation/roam";
const entry = "/gaming-simulation";
const events = join(scratch, "events");
const launch = (page) => page.getByRole("button", { name: "Launch Game" });
const playHere = (page) => page.getByRole("button", { name: "Play here" });
const readEvents = () =>
  existsSync(events) ? readFileSync(events, "utf8") : "";
const summary = [];
const asset = join(scratch, "ann-arbor", "free-roam.json");
const original = readFileSync(asset, "utf8");
const requests = [];
let start;
test.beforeEach(async ({ page }) => {
  requests.length = 0;
  page.on("request", (request) => {
    if (
      new URL(page.url()).pathname === entry &&
      request.url().startsWith("http") &&
      new URL(request.url()).hostname !== "127.0.0.1"
    )
      requests.push(new URL(request.url()).hostname);
  });
  await page.goto("/login");
  await page.getByLabel("Username").fill(process.env.SHERPAI_GATE_USER);
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SHERPAI_GATE_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await page
    .getByRole("region", { name: "Workspaces" })
    .getByRole("link", { name: "Gaming Simulation", exact: true })
    .click();
  await expect(page).toHaveURL(entry);
  await expect(launch(page)).toBeEnabled();
});
test.afterEach(async () => {
  expect(requests).toEqual([]);
});

async function startDrive(
  page,
  scenario = "smoke",
  vehicle = "sedan",
  graphics = "high",
) {
  writeFileSync(events, "");
  writeFileSync(join(scratch, "scenario"), scenario);
  await page.getByRole("combobox", { name: "Vehicle" }).selectOption(vehicle);
  await page.getByLabel("Graphics quality").selectOption(graphics);
  const post = page.waitForResponse(
    (r) => r.url().endsWith(api) && r.request().method() === "POST",
  );
  start = Date.now();
  await (scenario === "web" ? playHere(page) : launch(page)).click();
  expect((await post).status()).toBe(202);
  await expect
    .poll(() => readEvents(), { timeout: 60000 })
    .toContain("PLAYABLE ");
  if (scenario !== "web")
    await expect(
      page.getByRole("button", { name: "Game running" }),
    ).toBeDisabled({ timeout: 10000 });
  expect(readEvents()).toContain('"vehicle":"' + vehicle + '"');
  expect(readEvents()).toContain('"graphics":"' + graphics + '"');
}
async function finish(page, { web = false } = {}) {
  await expect
    .poll(() => existsSync(join(scratch, ".playing")), {
      timeout: 155000,
      intervals: [250, 500, 1000],
    })
    .toBe(false);
  const report = readEvents();
  expect(report).not.toMatch(/ERROR:|WARNING: ObjectDB|WARNING: Leaked/);
  const lines = report.split("\n");
  const values = (key) =>
    lines
      .filter((l) => l.startsWith(key + " "))
      .map((l) => l.substring(key.length + 1));
  const instances = values("INSTANCE");
  expect(instances).toHaveLength(1);
  expect(() => process.kill(Number(instances[0]), 0)).toThrow(/ESRCH/);
  expect(await (await page.request.get(api)).json()).toMatchObject({
    running: null,
    error: null,
    available: true,
  });
  await expect(page).toHaveURL(entry);
  await expect(launch(page)).toBeEnabled({ timeout: 10000 });
  const states = values("SHERPAI_GAME").map((x) => JSON.parse(x));
  const { firstFrameMs, elapsedMs, vehicle, graphics } = states.find(
    (s) => s.stage === "playable",
  );
  expect(firstFrameMs).toBeGreaterThan(0);
  expect(states.at(-1).stage).toBe("exiting");
  const journeys = values("SHERPAI_JOURNEY");
  const journey = web ? { embedded: true } : JSON.parse(journeys[0]);
  if (web) expect(journeys).toHaveLength(0);
  else expect(journey.passed).toBe(true);
  const peakBytes = Number(values("PEAK_RSS")[0]);
  expect(peakBytes).toBeGreaterThan(0);
  const item = {
    vehicle,
    preset: graphics,
    firstFrameMs,
    elapsedMs,
    clickToPlayableMs: Number(values("PLAYABLE")[0]) - start,
    peakBytes,
    ...journey,
  };
  summary.push(item);
  console.log("NATIVE_SESSION", JSON.stringify(item));
  return item;
}
test("1–3. Spawn, drive, pause, change settings, reset, cross cells and interact with traffic", async ({
  page,
}) => {
  await startDrive(page, "qa");
  const result = await finish(page);
  expect(result).toMatchObject({
    paused: true,
    resumed: true,
    reset: true,
    camera: true,
    graphics: true,
    fullscreen: true,
    approachedRed: true,
  });
  expect(result.distanceM).toBeGreaterThan(100);
  expect(result.cells).toBeGreaterThan(1);
  for (const key of ["redStops", "crossings", "arrivals", "laneTransitions"])
    expect(result[key]).toBeGreaterThan(0);
});
async function switchTo(page, name) {
  await page.locator("summary#workspace-switcher").click();
  await page
    .getByRole("navigation", { name: "Project workspace" })
    .getByRole("link", { name, exact: true })
    .click();
}
test("4. Driving and World work during a single native session, including reload and history", async ({
  page,
  baseURL,
}) => {
  await startDrive(page, "hold", "suv", "medium");
  try {
    await switchTo(page, "Driving Simulation");
    await expect(page).toHaveURL(/\/maps\/realworld-simulation/);
    await expect(page.locator("canvas.rw-world")).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 30000 },
    );
    await switchTo(page, "World Simulation");
    await expect(page).toHaveURL(/\/maps\/gaming-simulation/);
    const world = page.frameLocator("iframe.gaming-frame");
    await expect(world.locator("#walk")).toBeAttached();
    await expect(world.locator("#globe-about")).toBeEnabled();
    await switchTo(page, "Gaming Simulation");
    await expect(page).toHaveURL(entry);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Game running" }),
    ).toBeDisabled();
    const attempt = await page.request.post(api, {
      headers: { Origin: baseURL },
    });
    expect(attempt.status()).toBe(200);
    expect((await attempt.json()).running).toBe("roam");
    await page.goBack();
    await expect(page).toHaveURL(/\/maps\/gaming-simulation/);
    await page.goForward();
  } finally {
    writeFileSync(join(scratch, "finish-journey"), "");
    await expect
      .poll(() => existsSync(join(scratch, ".playing")), { timeout: 10000 })
      .toBe(false);
  }
  await finish(page);
});
test("5. A damaged vehicle checksum blocks the engine, then a repaired catalog launches", async ({
  page,
}) => {
  const catalog = JSON.parse(original);
  catalog.sha256["sedan-detail.scn"] = "0".repeat(64);
  writeFileSync(asset, JSON.stringify(catalog));
  try {
    await launch(page).click();
    await expect(page.getByText(/files are damaged or outdated/)).toBeVisible();
    expect(existsSync(join(scratch, ".playing"))).toBe(false);
  } finally {
    writeFileSync(asset, original);
  }
  await startDrive(page, "smoke", "pickup", "low");
  await finish(page);
});
test("6. Repeated launches relinquish their process, memory and ownership", async ({
  page,
}) => {
  for (let n = 0; n < 3; n++) {
    await startDrive(page);
    await finish(page);
    await page.goto("/");
    await page.goto(entry);
    await expect(launch(page)).toBeEnabled();
  }
  expect(summary.slice(-3)).toHaveLength(3);
});

// Read the center of the real canvas, excluding the corner instruments and
// browser controls. No city imagery is retained unless explicitly requested.
async function sample(canvas) {
  return canvas.evaluate((source) => {
    const small = document.createElement("canvas");
    small.width = 32;
    small.height = 18;
    const paint = small.getContext("2d");
    paint.drawImage(
      source,
      source.width / 4,
      source.height / 4,
      source.width / 2,
      source.height / 2,
      0,
      0,
      32,
      18,
    );
    return Array.from(paint.getImageData(0, 0, 32, 18).data);
  });
}

async function capture(page, name) {
  const folder = process.env.SHERPAI_WEB_CAPTURES;
  if (folder) await page.screenshot({ path: join(folder, name + ".png") });
}

function stage() {
  const last = readEvents()
    .split("\n")
    .filter((line) => line.startsWith("SHERPAI_GAME "))
    .at(-1);
  return last && JSON.parse(last.slice("SHERPAI_GAME ".length)).stage;
}

// Count successful submissions to the actual game canvas. Native draws, received
// JPEGs and display refreshes are separate measurements.
async function canvasTiming(canvas, durationMs) {
  const timer = await beginCanvasTrace(canvas);
  const { elapsedMs, marks } = await timer.evaluate(async (stop, duration) => {
    await new Promise((resolve) => setTimeout(resolve, duration));
    return stop();
  }, durationMs);
  await timer.dispose();
  return summarizeFrames(marks, elapsedMs);
}

function beginCanvasTrace(canvas) {
  return canvas.evaluateHandle((element) => {
    const context = element.getContext("2d");
    const draw = context.drawImage;
    const marks = [];
    context.drawImage = function (...args) {
      draw.apply(this, args);
      marks.push(performance.now());
    };
    const begin = performance.now();
    return () => {
      context.drawImage = draw;
      return {
        elapsedMs: performance.now() - begin,
        origin: performance.timeOrigin,
        marks,
      };
    };
  });
}

function summarizeFrames(marks, elapsedMs) {
  expect(elapsedMs).toBeGreaterThan(0);
  expect(marks.length).toBeGreaterThan(2);
  const intervals = marks.slice(1).map((end, i) => end - marks[i]);
  const sorted = [...intervals].sort((a, b) => a - b);
  const percentile = (p) => sorted[Math.floor(sorted.length * p)];
  const slow = sorted.slice(-Math.ceil(sorted.length * 0.01));
  return {
    frames: marks.length,
    elapsedMs,
    averageFps: (1000 * marks.length) / elapsedMs,
    onePercentLowFps: (1000 * slow.length) / slow.reduce((a, b) => a + b, 0),
    medianMs: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    worstMs: sorted.at(-1),
    intervals,
  };
}

function nativeSamples(log) {
  // Drop the first native reporting window, which overlaps the warm-up.
  const prefix = "WEB_FRAME_STATS ";
  return log
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .slice(1)
    .map((line) => JSON.parse(line.slice(prefix.length)));
}

async function libertyTiming(canvas, prefs) {
  // A fresh home gets this file only when Godot loaded the Liberty scene.
  expect(existsSync(join(prefs, "liberty.cfg"))).toBe(true);
  await canvas.evaluate(
    () => new Promise((resolve) => setTimeout(resolve, 2000)),
  );
  expect(stage()).toBe("playable");
  const offset = readEvents().length;
  const { intervals, ...timing } = await canvasTiming(canvas, 12000);
  const events = readEvents();
  const window = events.slice(offset);
  expect(events).not.toContain("WEB_DRIVE_MOVING");
  expect(window).not.toContain('"stage":"paused"');
  expect(stage()).toBe("playable");
  const result = {
    scene: "Liberty",
    vehicle: "sedan",
    graphics: "high",
    ...timing,
    native: nativeSamples(window),
  };
  console.log("BROWSER_CANVAS_12S", JSON.stringify(result));
  const folder = process.env.SHERPAI_WEB_CAPTURES;
  if (folder)
    writeFileSync(
      join(folder, "liberty-fps.json"),
      JSON.stringify({ ...result, intervals }),
    );
}

async function mungerTiming(canvas) {
  const timer = await beginCanvasTrace(canvas);
  let trace;
  try {
    // Arm the canvas recorder before allowing the first scripted physics tick.
    writeFileSync(join(scratch, "web-drive-ready"), "");
    let lastProgress;
    await expect
      .poll(
        () => {
          const log = readEvents();
          const progress = log
            .split("\n")
            .findLast((line) => line.startsWith("WEB_PROGRESS "));
          if (progress && progress !== lastProgress) {
            console.log(progress);
            lastProgress = progress;
          }
          return (
            log.includes("WEB_ROUTE ") || !existsSync(join(scratch, ".playing"))
          );
        },
        { timeout: 420000, intervals: [1000] },
      )
      .toBe(true);
  } finally {
    trace = await timer.evaluate((stop) => stop());
    await timer.dispose();
  }
  const log = readEvents();
  const line = log.split("\n").find((row) => row.startsWith("WEB_ROUTE "));
  expect(line, "Native driver must reach the end of the route").toBeTruthy();
  const route = JSON.parse(line.slice("WEB_ROUTE ".length));
  console.log("WEB_ROUTE", JSON.stringify(route));
  expect(route).toMatchObject({
    done: true,
    failed: false,
    turns: 6,
    physicsHz: 60,
  });
  expect(route.finish_gap_m).toBeLessThan(1.5);
  expect(route.preset).toBe("Cinematic");
  expect(route.gpuMedianMs).toBeGreaterThan(0);
  expect(route.drawCallsMedian).toBeGreaterThan(0);
  expect(route.trianglesMedian).toBeGreaterThan(0);
  // Use the two native wall-clock boundaries on this same Mac. Polling delay
  // after arrival and streamed frames from spawn preparation must not count.
  const marks = trace.marks.filter((time) => {
    const wall = trace.origin + time;
    return wall >= route.departureMs && wall < route.arrivalMs;
  });
  const { intervals, ...timing } = summarizeFrames(
    marks,
    route.arrivalMs - route.departureMs,
  );
  const native = nativeSamples(
    log.slice(log.indexOf("WEB_DEPARTURE "), log.indexOf("WEB_ROUTE ")),
  );
  console.log(
    "BROWSER_CANVAS_ROUTE",
    JSON.stringify({ ...timing, nativeWindows: native.length }),
  );
  const folder = process.env.SHERPAI_WEB_CAPTURES;
  if (folder)
    writeFileSync(
      join(folder, "munger-fps.json"),
      JSON.stringify({ route, ...timing, intervals, native }),
    );
}

async function exitPlayer(page, player) {
  await player.getByRole("button", { name: "Exit game" }).click();
  await expect(player).toBeHidden();
  await finish(page, { web: true });
  await expect(playHere(page)).toBeEnabled();
}

test("7. Play here drives the installed city, pauses and exits inside SherpAI", async ({
  page,
}) => {
  const route = existsSync(join(scratch, ".web-munger"));
  if (route) test.setTimeout(540000);
  await expect(playHere(page)).toBeEnabled();
  await capture(page, "launcher");
  await startDrive(page, "web", "sedan", route ? "cinematic" : "high");
  const player = page.getByRole("dialog", { name: "Gaming Simulation" });
  const canvas = player.getByRole("img", { name: "Ann Arbor Free Roam" });
  await expect(canvas).toBeVisible({ timeout: 15000 });
  for (const name of ["Pause", "Mute", "Fullscreen", "Exit game"])
    await expect(
      player.getByRole("button", { name, exact: true }),
    ).toBeEnabled();
  await expect
    .poll(async () => new Set(await sample(canvas)).size)
    .toBeGreaterThan(32);
  await expect(player.getByText(/^[1-9]\d* FPS$/)).toBeVisible({
    timeout: 10000,
  });
  const prefs = join(
    scratch,
    "Library/Application Support/Godot/app_userdata/SherpAI Gaming Simulation",
  );
  if (route) {
    try {
      await mungerTiming(canvas);
    } finally {
      await exitPlayer(page, player);
    }
    return;
  }
  if (existsSync(join(scratch, ".web-fps"))) await libertyTiming(canvas, prefs);
  const startFrame = await sample(canvas);
  await capture(page, "ready");
  await player.getByRole("button", { name: "Fullscreen" }).click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await canvas.focus();
  expect(readEvents()).not.toContain("WEB_DRIVE_MOVING");
  await page.keyboard.down("w");
  try {
    await expect
      .poll(readEvents, { timeout: 10000 })
      .toContain("WEB_DRIVE_MOVING");
    const { frames, medianMs, p95Ms } = await canvasTiming(canvas, 3000);
    console.log("BROWSER_CANVAS_3S", { frames, medianMs, p95Ms });
  } finally {
    await page.keyboard.up("w");
  }
  await expect
    .poll(async () => {
      const now = await sample(canvas);
      const difference = now.reduce(
        (sum, value, i) => sum + Math.abs(value - startFrame[i]),
        0,
      );
      return difference / now.length;
    })
    .toBeGreaterThan(1);
  await page.keyboard.press("c");
  // A camera change proves C reached Godot and that preferences are written
  // to the disposable home, even on a Mac with personal settings.
  await expect
    .poll(() =>
      ["liberty.cfg", "free-roam.cfg"].some((name) => {
        const path = join(prefs, name);
        return (
          existsSync(path) && /^camera=1$/m.test(readFileSync(path, "utf8"))
        );
      }),
    )
    .toBe(true);
  await capture(page, "driving");
  await page.keyboard.press("Escape");
  await expect.poll(stage).toBe("paused");
  await expect(player).toBeVisible();
  await expect(player.getByRole("button", { name: "Resume" })).toBeEnabled();
  await capture(page, "paused");
  // Hit the native Resume button through the scaled browser canvas.
  const bounds = await canvas.boundingBox();
  await canvas.click({
    position: { x: bounds.width * 0.14, y: bounds.height * 0.39 },
  });
  await expect.poll(stage).toBe("playable");
  await player.getByRole("button", { name: "Mute", exact: true }).click();
  await expect
    .poll(async () => (await (await page.request.get(api)).json()).muted)
    .toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect.poll(stage).toBe("paused");
  await page.reload();
  await expect(player.getByRole("button", { name: "Unmute" })).toBeEnabled();
  await expect
    .poll(async () => new Set(await sample(canvas)).size)
    .toBeGreaterThan(32);
  await player.getByRole("button", { name: "Resume" }).click();
  await expect.poll(stage).toBe("playable");
  await page.keyboard.press("Escape");
  await expect.poll(stage).toBe("paused");
  await exitPlayer(page, player);
});
