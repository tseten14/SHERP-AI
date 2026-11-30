import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const [origin, output, minutes = "30"] = process.argv.slice(2);
if (!origin || !output)
  throw Error(
    "Pass the local origin, output JSON and optional run length in minutes.",
  );
const duration = Number(minutes) * 60_000;
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
const samples = [],
  errors = [],
  gpuErrors = [];
const report = {
  durationRequestedMs: duration,
  browser: browser.version(),
  samples,
  errors,
  gpuErrors,
  completed: false,
};
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(12_000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /WebGL|SHADER|THREE\./i.test(m.text()))
      gpuErrors.push(m.text());
  });
  await page.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener("observe", ({ detail: r }) => {
      if (r.isWebGLRenderer && r.domElement.matches(".rw-world"))
        window.enduranceRenderer = r;
    });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  const world = page.locator(".rw-world[data-ready=true]");
  await world.waitFor({ timeout: 60_000 });
  const sel = (name) => page.getByRole("combobox", { name, exact: true });
  const mode = (name) => page.getByRole("button", { name, exact: true });
  const traffic = mode("Traffic & Pedestrians");
  assert.equal(await traffic.getAttribute("aria-pressed"), "true");
  assert.equal(await mode("Drive").getAttribute("aria-pressed"), "true");
  assert.equal(await mode("Walk").count(), 0);
  await sel("Rendering profile").selectOption("Reality+");
  const start = performance.now();
  const presets = [
    "Central campus · Diag",
    "Downtown · Main and Liberty",
    "Burns Park neighborhood",
    "Huron River · Broadway Bridge",
    "Michigan Stadium",
    "State Street shops",
  ];
  const fleet = ["sedan", "semi", "box-truck", "van", "bus", "pickup"];
  let iteration = 0;
  while (performance.now() - start < duration) {
    const begin = performance.now();
    const drone = iteration % 3 === 2;
    await mode(drone ? "Drone" : "Drive").click();
    if (!drone)
      await sel("Player vehicle").selectOption(
        fleet[Math.floor((iteration * 2) / 3) % fleet.length],
      );
    if (iteration % 3 === 0)
      await sel("Ann Arbor scenes").selectOption(
        presets[Math.floor(iteration / 3) % presets.length],
      );
    await sel("Weather").selectOption(
      ["clear", "overcast", "rain", "snow"][Math.floor(iteration / 2) % 4],
    );
    if (iteration % 5 === 2) {
      await traffic.click();
      await page.waitForFunction(
        () =>
          document.querySelector("[data-pedestrians]")?.dataset.pedestrians ===
          "0",
      );
      await traffic.click();
    }
    if (iteration % 6 === 4) {
      await sel("Rendering profile").selectOption("Balanced");
      await page.waitForTimeout(1200);
      await sel("Rendering profile").selectOption("Reality+");
    }
    const camera = sel("Camera");
    await camera.selectOption(
      drone
        ? iteration % 2
          ? "Pilot view"
          : "Follow"
        : ["Chase", "Overhead", "Cinematic", "Driver view"][iteration % 4],
    );
    await world.focus();
    await page.keyboard.down("KeyW");
    if (drone) await page.keyboard.down("Space");
    await page.waitForTimeout(3500);
    if (drone) await page.keyboard.up("Space");
    await page.keyboard.down(iteration % 2 ? "KeyA" : "KeyD");
    await page.waitForTimeout(1500);
    await page.keyboard.up(iteration % 2 ? "KeyA" : "KeyD");
    await page.keyboard.up("KeyW");
    if (iteration === 8) {
      await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
      await new Promise((resolve) => setTimeout(resolve, 1800));
      await cdp.send("Page.setWebLifecycleState", { state: "active" });
    }
    const actual = await page.evaluate(() => {
      const renderer = window.enduranceRenderer,
        canvas = document.querySelector(".rw-world");
      if (!renderer || renderer.getContext().isContextLost())
        throw Error("Missing active simulation GL context");
      const pop = document.querySelector("[data-pedestrians]");
      return {
        center: canvas.dataset.sceneCenter,
        actor: canvas.dataset.coordinates,
        vehicles: Number(pop?.dataset.vehicles),
        pedestrians: Number(pop?.dataset.pedestrians),
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        messages: [...document.querySelectorAll(".rw-shell [role=alert]")].map(
          (el) => el.textContent,
        ),
      };
    });
    const metrics = Object.fromEntries(
      (await cdp.send("Performance.getMetrics")).metrics.map((m) => [
        m.name,
        m.value,
      ]),
    );
    assert.equal(actual.messages.length, 0);
    samples.push({
      iteration,
      elapsedSeconds: Math.round((performance.now() - start) / 1000),
      mode: drone ? "Drone" : "Drive",
      ...actual,
      jsHeapBytes: metrics.JSHeapUsedSize,
    });
    await writeFile(output, JSON.stringify(report, null, 2) + "\n");
    iteration++;
    // Keep exploring between inspections. Ground runs alternate acceleration and
    // braking, drone runs cross active-window boundaries under manual power.
    await world.focus();
    let cycle = 0;
    while (
      performance.now() - begin < 58_000 &&
      performance.now() - start < duration
    ) {
      const key = drone || cycle % 3 !== 2 ? "KeyW" : "KeyS";
      await page.keyboard.down(key);
      if (drone && cycle % 3 === 0) await page.keyboard.down("Shift");
      const remaining = Math.min(
        58_000 - (performance.now() - begin),
        duration - (performance.now() - start),
      );
      await page.waitForTimeout(
        Math.max(0, Math.min(remaining, cycle % 2 ? 5100 : 7400)),
      );
      await page.keyboard.up(key);
      await page.keyboard.up("Shift");
      if (!drone) {
        await page.keyboard.down(cycle % 2 ? "KeyD" : "KeyA");
        await page.waitForTimeout(530);
        await page.keyboard.up(cycle % 2 ? "KeyD" : "KeyA");
      }
      cycle++;
    }
  }
  report.elapsedWallSeconds = Math.round((performance.now() - start) / 1000);
  assert.deepEqual(errors, []);
  assert.deepEqual(gpuErrors, []);
  report.completed = true;
} catch (e) {
  report.failure = String(e);
  process.exitCode = 1;
} finally {
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  await browser.close();
}
