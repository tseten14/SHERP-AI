import assert from "node:assert/strict";
import { webkit } from "playwright";

const [origin = "http://127.0.0.1:3152"] = process.argv.slice(2);
const browser = await webkit.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1060, height: 700 },
  });
  const failures = [];
  page.on("pageerror", (err) => failures.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && /THREE|shader|WebGL/i.test(msg.text()))
      failures.push(msg.text());
  });
  await page.addInitScript(() => {
    const counts = {};
    const proto = WebGL2RenderingContext.prototype;
    for (const kind of [
      "Buffer",
      "Texture",
      "Framebuffer",
      "Renderbuffer",
      "Program",
    ]) {
      const live = new WeakSet();
      counts[kind] = 0;
      for (const [verb, delta] of [
        ["create", 1],
        ["delete", -1],
      ]) {
        const name = verb + kind;
        const original = proto[name];
        proto[name] = function (...args) {
          const result = original.apply(this, args);
          const obj = delta === 1 ? result : args[0];
          if (
            obj &&
            this.canvas.matches?.(".rw-world") &&
            (delta === 1 || live.has(obj))
          ) {
            if (delta > 0) live.add(obj);
            else live.delete(obj);
            counts[kind] += delta;
          }
          return result;
        };
      }
    }
    window.simulationResources = () => ({ ...counts });
    window.simulationContextLosses = 0;
    document.addEventListener(
      "webglcontextlost",
      (event) => {
        if (event.target.matches?.(".rw-world"))
          window.simulationContextLosses++;
      },
      true,
    );
    localStorage.setItem("sherpai.realworld.graphics", "Low");
  });
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 50000 });
  const originalCanvas = await canvas.elementHandle();
  const profile = page.getByRole("combobox", {
    name: "Rendering profile",
    exact: true,
  });
  const snapshot = () => page.evaluate(() => window.simulationResources());
  const coordinate = await canvas.getAttribute("data-scene-center");
  const samples = [];
  for (let i = 0; i < 4; i++) {
    await profile.selectOption("Reality View");
    await page.waitForFunction(
      () =>
        Number(document.querySelector(".rw-world").dataset.capturePoints) > 0,
      undefined,
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Drive", exact: true }).click();
    await page.getByLabel("Weather", { exact: true }).selectOption("rain");
    await page.waitForTimeout(400);
    await page.getByLabel("Weather", { exact: true }).selectOption("clear");
    await page.getByRole("button", { name: "Drone", exact: true }).click();
    await page.waitForTimeout(300);
    await profile.selectOption("Low");
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page.waitForTimeout(600);
    assert.equal(await canvas.getAttribute("data-scene-center"), coordinate);
    assert.ok(
      await canvas.evaluate(
        (current, initial) => current === initial,
        originalCanvas,
      ),
    );
    samples.push(await snapshot());
  }
  async function locate(query) {
    await page.getByLabel("Find a location", { exact: true }).fill(query);
    await page.getByLabel("Find a location", { exact: true }).press("Enter");
    await page.getByRole("button", { name: query, exact: true }).click();
    await page.waitForFunction(
      (q) => document.querySelector(".rw-world")?.dataset.sceneCenter === q,
      query,
      { timeout: 30000 },
    );
  }
  await profile.selectOption("Reality View");
  await locate("-83.72975,42.26685");
  await page.waitForFunction(
    () =>
      Number(document.querySelector(".rw-world").dataset.capturePoints) === 0,
  );
  await locate(coordinate);
  await page.waitForFunction(
    () => Number(document.querySelector(".rw-world").dataset.capturePoints) > 0,
    undefined,
    { timeout: 30000 },
  );
  const points = Number(await canvas.getAttribute("data-capture-points"));
  const resources = await snapshot();
  const contextLosses = await page.evaluate(
    () => window.simulationContextLosses,
  );
  assert.equal(contextLosses, 0);
  assert.deepEqual(failures, []);
  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        fourCycles: samples,
        restoredPoints: points,
        afterReloadingScene: resources,
        contextLosses,
        failures,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
