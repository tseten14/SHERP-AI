// Measure main-camera Three.js renders. The callback interval includes CPU/GPU scheduling and vsync.
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const [origin, output] = process.argv.slice(2);
if (!origin || !output)
  throw new Error("Pass the local app origin and an output JSON path.");
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /THREE|shader|WebGL/i.test(m.text()))
      errors.push(m.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Reality View");
    const events = new EventTarget();
    window.__THREE_DEVTOOLS__ = events;
    events.addEventListener("observe", ({ detail: renderer }) => {
      if (
        !renderer.isWebGLRenderer ||
        !renderer.domElement?.matches(".rw-world")
      )
        return;
      const render = renderer.render;
      renderer.render = function (scene, camera) {
        const sample =
          window.presentedFrames &&
          !this.getRenderTarget() &&
          camera.isPerspectiveCamera &&
          scene.isScene &&
          scene.children.length > 6;
        const when = sample ? performance.now() : 0;
        const value = render.call(this, scene, camera);
        if (sample)
          window.presentedFrames.push([
            when,
            this.info.render.calls,
            this.info.render.triangles,
          ]);
        return value;
      };
    });
  });
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  await page.locator(".rw-world[data-ready=true]").waitFor({ timeout: 60_000 });
  const results = [];
  for (const mode of ["Overview", "Drive", "Drone"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.waitForTimeout(3000);
    const sample = await page.evaluate(async () => {
      window.presentedFrames = [];
      await new Promise((resolve) => setTimeout(resolve, 4000));
      const rows = window.presentedFrames;
      window.presentedFrames = null;
      if (rows.length < 2)
        throw new Error("Too few main-camera draws to measure.");
      const quantile = (xs, q) =>
        xs.toSorted((a, b) => a - b)[Math.ceil(q * xs.length) - 1];
      const intervals = rows.slice(1).map(([time], i) => time - rows[i][0]);
      return {
        renderCount: rows.length,
        elapsedMs: Math.round(rows.at(-1)[0] - rows[0][0]),
        fps: +(
          (1000 * (rows.length - 1)) /
          (rows.at(-1)[0] - rows[0][0])
        ).toFixed(1),
        medianIntervalMs: +quantile(intervals, 0.5).toFixed(1),
        p95IntervalMs: +quantile(intervals, 0.95).toFixed(1),
        drawsMedian: quantile(
          rows.map((x) => x[1]),
          0.5,
        ),
        trianglesMedian: quantile(
          rows.map((x) => x[2]),
          0.5,
        ),
      };
    });
    results.push({ mode, ...sample });
  }
  await writeFile(
    output,
    JSON.stringify(
      {
        browser: browser.version(),
        renderer: "ANGLE Metal",
        profile: "Reality View",
        results,
        errors,
      },
      null,
      2,
    ) + "\n",
  );
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  await browser.close();
}
