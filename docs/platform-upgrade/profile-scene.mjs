import { chromium } from "playwright";
const origin = process.argv[2] ?? "http://127.0.0.1:3000";
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  await page.addInitScript(() => {
    window.sceneDraws = 0;
    for (const key of [
      "drawArrays",
      "drawElements",
      "drawArraysInstanced",
      "drawElementsInstanced",
    ]) {
      const original = WebGL2RenderingContext.prototype[key];
      WebGL2RenderingContext.prototype[key] = function (...args) {
        if (this.canvas.classList?.contains("rw-world")) window.sceneDraws++;
        return original.apply(this, args);
      };
    }
  });
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 45000 });
  await page.evaluate(() => {
    window.originalSimulation = document.querySelector(".rw-world");
  });
  async function sample() {
    return page.evaluate(async () => {
      const draws = window.sceneDraws,
        start = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return {
        elapsedMs: Math.round(performance.now() - start),
        sceneDraws: window.sceneDraws - draws,
        telemetry: [...document.querySelectorAll(".rw-shell p")]
          .find((p) => p.textContent.includes("GPU geometries"))
          ?.textContent?.trim(),
      };
    });
  }
  async function open(name) {
    await page.locator(".instrument-header summary").click();
    await page
      .getByRole("navigation", { name: "Project workspace" })
      .getByRole("link", { name, exact: true })
      .click();
  }
  const active = await sample();
  await open("ThermalPredict AI");
  await canvas.waitFor({ state: "hidden" });
  const hidden = await sample();
  await open("RealWorld Simulation");
  await canvas.waitFor();
  const restored = await sample();
  const sameCanvas = await page.evaluate(
    () => document.querySelector(".rw-world") === window.originalSimulation,
  );
  console.log(
    JSON.stringify(
      {
        method:
          "Software WebGL2 draw calls over three equal windows; default scene on localhost",
        active,
        hidden,
        restored,
        sameCanvas,
      },
      null,
      2,
    ),
  );
  if (
    !active.sceneDraws ||
    hidden.sceneDraws ||
    !restored.sceneDraws ||
    !sameCanvas
  )
    process.exitCode = 1;
} finally {
  await browser.close();
}
