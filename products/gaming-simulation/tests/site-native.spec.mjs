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
  await launch(page).click();
  expect((await post).status()).toBe(202);
  await expect
    .poll(() => readEvents(), { timeout: 20000 })
    .toContain("PLAYABLE ");
  await expect(page.getByRole("button", { name: "Game running" })).toBeDisabled(
    { timeout: 10000 },
  );
  expect(readEvents()).toContain('"vehicle":"' + vehicle + '"');
  expect(readEvents()).toContain('"graphics":"' + graphics + '"');
}
async function finish(page) {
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
  const journey = JSON.parse(values("SHERPAI_JOURNEY")[0]);
  expect(journey.passed).toBe(true);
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
