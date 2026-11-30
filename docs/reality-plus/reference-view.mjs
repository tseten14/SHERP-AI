// The upstream project exposes game.ready, renderer and camera in its own test mode.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
const [label, origin, output] = process.argv.slice(2);
if (!label || !origin || !output)
  throw Error(
    "Pass local|published, Open World origin and an output directory.",
  );
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
const results = [];
try {
  for (const [scene, lat, lon] of [
    ["ann-arbor", 42.27952, -83.74852],
    ["davis", 38.54487, -121.74363],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const page = await ctx.newPage();
    const issues = new Set(),
      failed = new Map();
    const start = Date.now();
    page.on("pageerror", (e) => issues.add(e.message.slice(0, 220)));
    page.on("requestfailed", (r) => {
      const host = new URL(r.url()).hostname;
      failed.set(host, (failed.get(host) ?? 0) + 1);
    });
    const url = new URL("/", origin);
    url.searchParams.set("at", lat + "," + lon + ",0");
    url.searchParams.set("test", "1");
    try {
      const response = await page.goto(url.href, {
        waitUntil: "domcontentloaded",
        timeout: 75_000,
      });
      await page.waitForFunction(
        () => window.game?.ready && window.game.world?.chunks.size > 0,
        null,
        { timeout: 80_000 },
      );
      const readyMs = Date.now() - start;
      await page.evaluate(() => {
        game.atmo.setTimeMode("day");
        game.atmo.setWeatherMode("clear");
        game.setView(0.2, 0.15, 6);
      });
      await page.waitForTimeout(3000);
      const survey = await page.evaluate(async () => {
        const g = game,
          r = g.renderer;
        const stamps = [];
        await new Promise((resolve) => {
          const start = performance.now();
          const f = (t) => {
            stamps.push(t);
            if (t - start < 2000) requestAnimationFrame(f);
            else resolve();
          };
          requestAnimationFrame(f);
        });
        let roads = 0,
          buildings = 0;
        for (const c of g.world.chunks.values()) {
          roads += c.roads?.length ?? 0;
          buildings += c.buildings?.length ?? 0;
        }
        const p = r.domElement.getContext("webgl2");
        const ext = p.getExtension("WEBGL_debug_renderer_info");
        return {
          roads,
          buildings,
          renderer: ext
            ? p.getParameter(ext.UNMASKED_RENDERER_WEBGL)
            : p.getParameter(p.RENDERER),
          fullChunks: g.chunks.stats.full,
          liteChunks: g.chunks.stats.lite,
          mapTiles: g.chunks.stats.tiles,
          draws: r.info.render.calls,
          triangles: r.info.render.triangles,
          geometries: r.info.memory.geometries,
          textures: r.info.memory.textures,
          rafFps: (1000 * (stamps.length - 1)) / (stamps.at(-1) - stamps[0]),
        };
      });
      await page.screenshot({
        path: join(output, label + "-" + scene + ".jpg"),
        type: "jpeg",
        quality: 87,
      });
      results.push({
        scene,
        url: url.href,
        status: response.status(),
        readyMs,
        ...survey,
        issues: [...issues],
        failedHosts: Object.fromEntries(failed),
      });
      console.log(label, scene, survey.fullChunks, survey.triangles);
    } catch (error) {
      results.push({
        scene,
        url: url.href,
        error: error.message.slice(0, 300),
        issues: [...issues],
        failedHosts: Object.fromEntries(failed),
        visible: await page
          .locator("body")
          .innerText()
          .then((v) => v.slice(0, 300))
          .catch(() => ""),
      });
      await page
        .screenshot({
          path: join(output, label + "-" + scene + "-unavailable.jpg"),
          type: "jpeg",
          timeout: 8000,
        })
        .catch(() => {});
      console.error(label, scene, error.message.slice(0, 200));
    }
    await ctx.close();
    await writeFile(
      join(output, label + ".json"),
      JSON.stringify({ browser: browser.version(), results }, null, 2) + "\n",
    );
  }
} finally {
  await browser.close();
}
