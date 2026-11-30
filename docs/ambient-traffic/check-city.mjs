// Sample the default population through the shipped toolbar and location search in a new browser context.
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
const [origin, output] = process.argv.slice(2);
if (!origin || !output)
  throw Error("Pass a local app origin and an output JSON file.");
const sites = JSON.parse(
  await readFile(new URL("geography-sites.json", import.meta.url), "utf8"),
);
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const errors = [],
    samples = [];
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  await page.addInitScript(() => {
    const events = new EventTarget();
    window.__THREE_DEVTOOLS__ = events;
    events.addEventListener("observe", ({ detail: renderer }) => {
      if (
        !renderer.isWebGLRenderer ||
        !renderer.domElement?.matches(".rw-world")
      )
        return;
      const render = renderer.render;
      let world;
      renderer.render = function (scene, camera) {
        if (
          !renderer.getRenderTarget() &&
          camera.isPerspectiveCamera &&
          scene.children.length > 6
        )
          world = scene;
        return render.call(this, scene, camera);
      };
      window.readWorldResources = () => ({
        ...renderer.info.memory,
        canvases: document.querySelectorAll("canvas.rw-world").length,
        trafficGroups: world?.getObjectsByProperty(
          "name",
          "Simulated street traffic",
        ).length,
        frames: renderer.info.render.frame,
      });
    });
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && /realworld\/mobility/.test(r.url()))
      errors.push(new URL(r.url()).pathname);
  });
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  const canvas = page.locator(".rw-world[data-ready=true]"),
    toggle = page.getByRole("button", { name: "Traffic & Pedestrians" });
  await canvas.waitFor({ timeout: 45000 });
  if ((await toggle.getAttribute("aria-pressed")) !== "true")
    throw Error("Fresh session started without traffic");
  const readout = page.getByLabel("Ambient population");
  for (const [i, [name, coords]] of Object.entries(sites).entries()) {
    const search = page.getByLabel("Find a location", { exact: true }),
      label = coords.join(",");
    await search.fill(label);
    await search.press("Enter");
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.waitForFunction(
      (s) => document.querySelector(".rw-world")?.dataset.sceneCenter === s,
      label,
      { timeout: 40000 },
    );
    const mode = ["Drive", "Drone", "Walk", "Overview"][i % 4];
    await page.getByRole("button", { name: mode, exact: true }).click();
    if (mode === "Drive" && i === 4)
      await page
        .getByRole("combobox", { name: "Camera", exact: true })
        .selectOption("Overhead");
    await page.waitForTimeout(900);
    const counts = await readout.evaluate((e) => ({ ...e.dataset }));
    samples.push({ name, coords, mode, ...counts });
  }
  const resources = () =>
    page.evaluate(() => ({
      ...window.readWorldResources(),
      ...document.querySelector("[aria-label='Ambient population']").dataset,
    }));
  const cycles = [];
  for (let i = 0; i < 10; i++) {
    await toggle.click();
    await page.waitForFunction(
      () => document.querySelector("[data-vehicles]")?.dataset.vehicles === "0",
    );
    const off = await resources();
    await toggle.click();
    await page.waitForFunction(
      () =>
        Number(document.querySelector("[data-vehicles]")?.dataset.vehicles) > 0,
    );
    cycles.push({ off, on: await resources() });
  }
  const endurance = [];
  const start = performance.now();
  for (let i = 0; i <= 6; i++) {
    if (i) await page.waitForTimeout(15000);
    endurance.push({
      elapsedSeconds: Math.round((performance.now() - start) / 1000),
      ...(await resources()),
    });
  }
  await writeFile(
    output,
    JSON.stringify({ samples, cycles, endurance, errors }, null, 2) + "\n",
  );
  if (
    errors.length ||
    samples.some((s) => !Number(s.vehicles)) ||
    cycles.some(
      ({ off, on }) =>
        Number(off.parked) ||
        Number(off.pedestrians) ||
        !Number(on.pedestrians),
    ) ||
    endurance.some(
      (s, i) =>
        s.canvases !== 1 ||
        s.trafficGroups !== 1 ||
        (i > 0 && s.frames <= endurance[i - 1].frames),
    )
  )
    throw Error(
      "City sampling reported missing actors, duplicate scenes, a stalled renderer or runtime errors",
    );
} finally {
  await browser.close();
}
