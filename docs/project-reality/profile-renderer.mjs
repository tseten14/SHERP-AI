// Browser diagnostics only. Instrument local allocations before Three initializes.
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
const [origin, output, driver, ...profiles] = process.argv.slice(2);
if (!origin || !output || !profiles.length)
  throw Error("Pass URL, JSON path, metal/software and profile names.");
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
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const memory = new WeakMap(),
      targets = new WeakMap();
    const bytes = { buffer: 0, texture: 0, renderbuffer: 0 };
    const formats = new Map([
      [0x8058, 4],
      [0x8c43, 4],
      [0x8051, 3],
      [0x8229, 1],
      [0x822b, 2],
      [0x881a, 8],
      [0x8814, 16],
      [0x81a5, 2],
      [0x81a6, 4],
      [0x88f0, 4],
      [0x822d, 2],
      [0x822e, 4],
      [0x8c3a, 4],
    ]);
    function set(o, type, size) {
      if (!o || !Number.isFinite(size)) return;
      bytes[type] += size - (memory.get(o) || 0);
      memory.set(o, size);
    }
    function hook(key, callback) {
      const original = proto[key];
      proto[key] = function (...args) {
        const result = original.apply(this, args);
        if (this.canvas.matches?.(".rw-world")) callback.call(this, ...args);
        return result;
      };
    }
    function state(gl) {
      let m = targets.get(gl);
      if (!m) {
        m = new Map();
        targets.set(gl, m);
      }
      return m;
    }
    for (const [kind, cls] of [
      ["buffer", "Buffer"],
      ["texture", "Texture"],
      ["renderbuffer", "Renderbuffer"],
    ]) {
      hook("bind" + cls, function (t, o) {
        state(this).set(kind + "-" + t, o);
      });
      hook("delete" + cls, function (o) {
        set(o, kind, 0);
      });
    }
    hook("bufferData", function (t, data, usage, offset, length) {
      const size =
        typeof data === "number"
          ? data
          : length
            ? length * (data?.BYTES_PER_ELEMENT || 1)
            : (data?.byteLength || 0) -
              (offset || 0) * (data?.BYTES_PER_ELEMENT || 1);
      set(state(this).get("buffer-" + t), "buffer", size);
    });
    hook("texStorage2D", function (t, levels, f, w, h) {
      let size = 0;
      const bpp = formats.get(f);
      if (!bpp) return;
      for (let i = 0; i < levels; i++) {
        size += w * h * bpp;
        w = Math.max(1, w >> 1);
        h = Math.max(1, h >> 1);
      }
      set(
        state(this).get("texture-" + t),
        "texture",
        size * (t === this.TEXTURE_CUBE_MAP ? 6 : 1),
      );
    });
    hook("renderbufferStorage", function (t, f, w, h) {
      set(
        state(this).get("renderbuffer-" + t),
        "renderbuffer",
        w * h * (formats.get(f) || 0),
      );
    });
    hook("renderbufferStorageMultisample", function (t, samples, f, w, h) {
      set(
        state(this).get("renderbuffer-" + t),
        "renderbuffer",
        Math.max(1, samples) * w * h * (formats.get(f) || 0),
      );
    });
    window.realityGLBytes = () => ({ ...bytes });
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /THREE|GLSL|WebGL/i.test(m.text()))
      errors.push(m.text());
  });
  const results = [];
  await page.goto(new URL("/robots.txt", origin).href);
  for (const profile of profiles) {
    await page.evaluate(
      (value) => localStorage.setItem("sherpai.realworld.graphics", value),
      profile,
    );
    await page.goto(new URL("/maps/realworld-simulation", origin).href);
    const canvas = page.locator(".rw-world[data-ready=true]");
    await canvas.waitFor({ timeout: 60000 });
    if (
      !(await page
        .getByRole("combobox", { name: "Rendering profile", exact: true })
        .count())
    )
      await page.getByText("Layers & graphics", { exact: true }).click();
    await page
      .getByRole("combobox", { name: /^(Quality|Rendering profile)$/ })
      .selectOption(profile);
    for (const mode of ["Overview", "Drive", "Drone"]) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await page.waitForTimeout(profile === "Reality View" ? 3400 : 1800);
      const result = await page.evaluate(async () => {
        const canvas = document.querySelector(".rw-world"),
          gl = canvas.getContext("webgl2");
        const start = performance.now(),
          times = [];
        let prev;
        await new Promise((r) => {
          const f = (t) => {
            if (prev) times.push(t - prev);
            prev = t;
            if (t - start >= 3200) r();
            else requestAnimationFrame(f);
          };
          requestAnimationFrame(f);
        });
        const vals = times.toSorted((a, b) => a - b);
        const res = performance
          .getEntriesByType("resource")
          .filter((r) => /\/realworld\//.test(r.name));
        return {
          fps: +((1000 * vals.length) / vals.reduce((a, b) => a + b)).toFixed(
            1,
          ),
          p95ms: +vals[Math.ceil(0.95 * vals.length) - 1].toFixed(1),
          trackedWebGLBytes: window.realityGLBytes(),
          buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
          sourceAssetBytes: res.reduce((a, r) => a + r.encodedBodySize, 0),
          slowestAssetMs: Math.round(
            Math.max(0, ...res.map((r) => r.duration)),
          ),
          webgpuExposed: !!navigator.gpu,
        };
      });
      let inputToPoseMs = null;
      if (mode === "Drone") {
        await canvas.focus();
        const old = await canvas.getAttribute("data-coordinates"),
          t = Date.now();
        await page.keyboard.down("KeyW");
        await page.waitForFunction(
          (old) =>
            document.querySelector(".rw-world").dataset.coordinates !== old,
          old,
        );
        inputToPoseMs = Date.now() - t;
        await page.keyboard.up("KeyW");
      }
      results.push({
        profile,
        mode,
        ...result,
        inputToPublishedPoseMs: inputToPoseMs,
      });
    }
    console.log(profile, results.at(-1).fps);
    await writeFile(
      output,
      JSON.stringify({ driver, results, errors }, null, 2) + "\n",
    );
  }
  if (errors.length) throw Error(errors.join("\n"));
} finally {
  await browser.close();
}
