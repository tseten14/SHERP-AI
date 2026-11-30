import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";

const [baseline, release, out] = process.argv.slice(2);
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
const results = {};
try {
  for (const [name, origin] of Object.entries({ baseline, release })) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    await ctx.addInitScript(() => {
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener("observe", ({ detail }) => {
        if (detail.isWebGLRenderer && detail.domElement.matches(".rw-world"))
          window.resourceRenderer = detail;
      });
    });
    const page = await ctx.newPage(),
      cdp = await ctx.newCDPSession(page);
    await cdp.send("Performance.enable");
    await page.goto(origin + "/maps/realworld-simulation");
    await page
      .locator(".rw-world[data-ready=true]")
      .waitFor({ timeout: 45000 });
    await page.getByRole("button", { name: "Drive", exact: true }).click();
    await page
      .getByLabel("Rendering profile", { exact: true })
      .selectOption(name === "baseline" ? "Reality View" : "Reality+");
    const rows = [];
    for (let iteration = 0; iteration < 5; iteration++) {
      for (const scene of [
        "Downtown · Main and Liberty",
        "Burns Park neighborhood",
        "Central campus · Diag",
      ]) {
        await page
          .getByLabel("Ann Arbor scenes", { exact: true })
          .selectOption(scene);
        await page.waitForTimeout(1900);
      }
      await page
        .getByRole("button", { name: "Traffic & Pedestrians", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Traffic & Pedestrians", exact: true })
        .click();
      await page.waitForTimeout(1000);
      await cdp.send("HeapProfiler.collectGarbage");
      const metrics = Object.fromEntries(
        (await cdp.send("Performance.getMetrics")).metrics.map((v) => [
          v.name,
          v.value,
        ]),
      );
      const info = await page.evaluate(() => ({
        center: document.querySelector(".rw-world").dataset.sceneCenter,
        meshBuffers: window.resourceRenderer.info.memory.geometries,
        textures: window.resourceRenderer.info.memory.textures,
      }));
      rows.push({
        iteration,
        jsHeapAfterGC: metrics.JSHeapUsedSize,
        domNodes: metrics.Nodes,
        jsListeners: metrics.JSEventListeners,
        ...info,
      });
    }
    results[name] = rows;
    await ctx.close();
  }
  await writeFile(out, JSON.stringify(results, null, 2) + "\n");
} finally {
  await browser.close();
}
