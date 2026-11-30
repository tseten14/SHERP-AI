import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const [origin, prefix, driver] = process.argv.slice(2);
if (!origin || !prefix)
  throw Error("Pass the local server URL and output prefix.");
const browser = await chromium.launch({
  headless: true,
  args:
    driver === "metal"
      ? ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const start = Date.now();
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  await page.locator(".rw-world[data-ready=true]").waitFor({ timeout: 60000 });
  const readyMs = Date.now() - start;
  const samples = [];
  for (const mode of ["Overview", "Drive", "Drone"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.waitForTimeout(1000);
    const intervals = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const times = [];
          const start = performance.now();
          let last;
          function frame(now) {
            if (last !== undefined) times.push(now - last);
            last = now;
            if (now - start < 5500) requestAnimationFrame(frame);
            else resolve(times);
          }
          requestAnimationFrame(frame);
        }),
    );
    const sorted = [...intervals].sort((a, b) => a - b);
    const telemetry = await page.locator(".rw-credits").textContent();
    samples.push({
      mode,
      frames: intervals.length,
      fps: +(
        (1000 * intervals.length) /
        intervals.reduce((a, b) => a + b, 0)
      ).toFixed(1),
      p95Ms: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(1),
      engine: telemetry?.match(
        /[\d.]+ fps · p95 [\d.]+ ms · [\d,]+ draws · [\d,]+ triangles\s*· [\d,]+ GPU geometries/,
      )?.[0],
    });
    if (mode === "Overview")
      await page.screenshot({
        path: prefix + ".jpg",
        type: "jpeg",
        quality: 82,
      });
  }
  const result = {
    viewport: "1280x800 @1x",
    renderer: await page.locator(".rw-world").evaluate((canvas) => {
      const gl = canvas.getContext("webgl2");
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "Unreported";
    }),
    browser: browser.version(),
    readyMs,
    samples,
    errors,
  };
  await writeFile(prefix + ".json", JSON.stringify(result, null, 2) + "\n");
  console.log(result);
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
