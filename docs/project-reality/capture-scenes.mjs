import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const [origin, directory, profile = "Balanced", driver = "metal"] =
  process.argv.slice(2);
if (!origin || !directory) throw Error("Pass server URL and output directory.");
await mkdir(directory, { recursive: true });
const locations = [
  ["campus", [-83.73825, 42.27695], "Overview", 14, "clear"],
  ["downtown", [-83.74852, 42.27952], "Drive", 14, "clear"],
  ["commercial", [-83.74096, 42.27564], "Walk", 14, "clear"],
  ["residential", [-83.72975, 42.26685], "Overview", 14, "clear"],
  ["intersection", [-83.7471, 42.28155], "Overview", 14, "clear"],
  ["parking", [-83.74583, 42.27892], "Drone", 14, "clear"],
  ["trees", [-83.72961, 42.26729], "Drive", 14, "clear"],
  ["flyover", [-83.7376, 42.2765], "Drone", 14, "clear"],
  ["night", [-83.74852, 42.27952], "Drive", 22, "clear"],
  ["wet", [-83.74852, 42.27952], "Drive", 14, "rain"],
];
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
  await page.addInitScript(
    (value) => localStorage.setItem("sherpai.realworld.graphics", value),
    profile,
  );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /WebGL|THREE|shader|GLSL/i.test(m.text()))
      errors.push(m.text());
  });
  const canvas = page.locator("canvas.rw-world");
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  await page.locator(".rw-world[data-ready=true]").waitFor({ timeout: 60000 });
  await page.getByText("Layers & graphics", { exact: true }).click();
  const selector = page.getByRole("combobox", {
    name: /^(Quality|Rendering profile)$/,
  });
  await selector.selectOption(profile);
  const labels = page.getByRole("checkbox", { name: /place labels/i });
  if (await labels.count()) await labels.uncheck();
  await page.getByText("Layers & graphics", { exact: true }).click();
  const samples = [];
  for (const [name, coord, mode, hour, weather] of locations) {
    const search = page.getByLabel("Find a location", { exact: true });
    await search.fill(coord.join(","));
    await search.press("Enter");
    const started = Date.now();
    await page
      .getByRole("button", { name: coord.join(","), exact: true })
      .click();
    await page.waitForFunction(
      (key) => document.querySelector(".rw-world")?.dataset.sceneCenter === key,
      coord.join(","),
      { timeout: 60000 },
    );
    const loadMs = Date.now() - started;
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.getByLabel("Weather", { exact: true }).selectOption(weather);
    await page.getByLabel("Time of day", { exact: true }).fill(String(hour));
    await page.getByRole("button", { name: "Hide panel", exact: true }).click();
    await page.waitForTimeout(1800);
    const stats = await page.evaluate(async () => {
      const gl = document.querySelector(".rw-world").getContext("webgl2");
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const intervals = [];
      let last;
      await new Promise((resolve) => {
        const start = performance.now();
        function frame(t) {
          if (last) intervals.push(t - last);
          last = t;
          if (t - start > 2200) resolve();
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      });
      const resources = performance
        .getEntriesByType("resource")
        .filter((r) => /\/realworld\//.test(r.name));
      return {
        fps: +(
          (1000 * intervals.length) /
          intervals.reduce((a, b) => a + b)
        ).toFixed(1),
        p95ms: +intervals
          .sort((a, b) => a - b)
          [Math.ceil(intervals.length * 0.95) - 1].toFixed(1),
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
        buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        assetBytes: resources.reduce((a, r) => a + r.encodedBodySize, 0),
        maxAssetMs: Math.round(
          Math.max(0, ...resources.map((r) => r.duration)),
        ),
      };
    });
    const at = await canvas.getAttribute("data-coordinates");
    await page.screenshot({
      type: "jpeg",
      quality: 84,
      path: path.join(directory, name + ".jpg"),
    });
    const telemetry = await page
      .locator(".rw-credits")
      .innerText()
      .catch(() => "");
    samples.push({
      name,
      coord,
      mode,
      hour,
      weather,
      at,
      loadMs,
      ...stats,
      telemetry: (await page.locator(".rw-credits").textContent()) || telemetry,
    });
    if (driver === "metal") {
      const recording = page.evaluate(async () => {
        const stream = document.querySelector(".rw-world").captureStream(24);
        const mimeType = [
          "video/webm;codecs=vp9",
          "video/webm;codecs=vp8",
        ].find(MediaRecorder.isTypeSupported);
        const rec = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: 1600000,
        });
        const parts = [];
        rec.ondataavailable = (e) => parts.push(e.data);
        const done = new Promise((r) => (rec.onstop = r));
        rec.start();
        await new Promise((r) => setTimeout(r, 2200));
        rec.stop();
        await done;
        stream.getTracks().forEach((t) => t.stop());
        const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
        let str = "";
        for (let i = 0; i < bytes.length; i += 8192)
          str += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(str);
      });
      await canvas.focus();
      if (mode === "Overview") {
        await page.mouse.move(610, 340);
        await page.mouse.down();
        await page.mouse.move(678, 349, { steps: 35 });
        await page.mouse.up();
      } else {
        await page.keyboard.down("KeyW");
        await page.waitForTimeout(1600);
        await page.keyboard.up("KeyW");
      }
      await writeFile(
        path.join(directory, name + ".webm"),
        Buffer.from(await recording, "base64"),
      );
    }
    await page.getByRole("button", { name: "Show panel", exact: true }).click();
    console.log(name, stats.fps);
    await writeFile(
      path.join(directory, "results.json"),
      JSON.stringify(
        { profile, driver, browser: browser.version(), errors, samples },
        null,
        2,
      ) + "\n",
    );
  }
  if (errors.length) throw Error(errors.join("\n"));
} finally {
  await browser.close();
}
