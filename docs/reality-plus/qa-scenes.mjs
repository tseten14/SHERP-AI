// Run from the repository root with the original or revised local production server.
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { PerspectiveCamera } from "three";

const [phase, origin, output, profile = "Reality View"] = process.argv.slice(2);
if (!["before", "after"].includes(phase) || !origin || !output)
  throw new Error(
    "Pass before|after, local origin, output directory and rendering profile.",
  );
const scenes = [
  ["downtown", [-83.74852, 42.27952], "Drive", 14, "clear"],
  ["campus", [-83.73825, 42.27695], "Walk", 14, "clear"],
  ["residential", [-83.7328, 42.2677], "Drive", 14, "clear"],
  ["highway", [-83.69011667, 42.32261111], "Drone", 14, "clear"],
  ["fuller-bridge", [-83.72536389, 42.28710833], "Drone", 14, "clear"],
  ["briarwood-parking", [-83.74814, 42.24133], "Drone", 14, "clear"],
  ["campus-aerial", [-83.73825, 42.27695], "Overview", 14, "clear"],
  ["wet-street", [-83.74852, 42.27952], "Drive", 16, "rain"],
  ["night-street", [-83.74852, 42.27952], "Drive", 22, "clear"],
  ["fuller-oblique", [-83.72536389, 42.28710833], "Drone", 14, "clear"],
  ["main-storefront", [-83.74852, 42.27952], "Overview", 14, "clear"],
];
const list = process.env.SCENES?.split(",");
await mkdir(join(output, phase), { recursive: true });
const posesFile = join(output, "camera-poses.json");
const poses =
  phase === "after" || process.env.REUSE_POSES
    ? JSON.parse(await readFile(posesFile, "utf8"))
    : {};
const browser = await chromium.launch({
  headless: true,
  args: [
    "--enable-gpu",
    "--use-gl=angle",
    "--use-angle=metal",
    "--enable-precise-memory-info",
  ],
});
const errors = [],
  results = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /THREE|shader|WebGL/i.test(m.text()))
      errors.push(m.text());
  });
  page.on("response", (r) => {
    if (!r.ok() && new URL(r.url()).pathname.startsWith("/realworld/"))
      errors.push(r.status() + " " + new URL(r.url()).pathname);
  });
  await page.addInitScript((profile) => {
    localStorage.setItem("sherpai.realworld.graphics", profile);
    performance.setResourceTimingBufferSize(3000);
    const events = new EventTarget();
    window.__THREE_DEVTOOLS__ = events;
    events.addEventListener("observe", ({ detail: r }) => {
      if (!r.isWebGLRenderer || !r.domElement?.matches(".rw-world")) return;
      const render = r.render;
      const gl = r.getContext();
      const timing = gl.getExtension("EXT_disjoint_timer_query_webgl2");
      const queries = [];
      const model = gl.getExtension("WEBGL_debug_renderer_info");
      window.deviceModel = model
        ? gl.getParameter(model.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
      let fixed;
      const boundCameras = new WeakSet();
      r.render = function (scene, camera) {
        const main =
          !r.getRenderTarget() &&
          camera.isPerspectiveCamera &&
          scene.isScene &&
          scene.children.length > 6;
        if (main && !boundCameras.has(camera)) {
          boundCameras.add(camera);
          const lookAt = camera.lookAt;
          // Explorer calls lookAt immediately before CPU culling, lighting and reflections.
          camera.lookAt = function (...args) {
            const result = lookAt.apply(this, args);
            if (window.fixedPose) {
              const p = window.fixedPose;
              this.position.fromArray(p.position);
              this.quaternion.fromArray(p.rotation);
              this.projectionMatrix.fromArray(p.projection);
              this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
              this.updateMatrixWorld(true);
            }
            return result;
          };
        }
        if (main && window.fixedPose) {
          const p = window.fixedPose;
          fixed ??= camera.clone();
          fixed.position.fromArray(p.position);
          fixed.quaternion.fromArray(p.rotation);
          fixed.projectionMatrix.fromArray(p.projection);
          fixed.projectionMatrixInverse.copy(fixed.projectionMatrix).invert();
          fixed.updateMatrixWorld(true);
          camera = fixed;
        }
        let query;
        if (main && timing) {
          const disjoint = gl.getParameter(timing.GPU_DISJOINT_EXT);
          while (
            queries.length &&
            (disjoint ||
              gl.getQueryParameter(queries[0].id, gl.QUERY_RESULT_AVAILABLE))
          ) {
            const completed = queries.shift();
            if (!disjoint) {
              const ns = gl.getQueryParameter(completed.id, gl.QUERY_RESULT);
              if (ns > 0 && completed.output === window.gpuTimes)
                completed.output.push(ns / 1e6);
            }
            gl.deleteQuery(completed.id);
          }
          if (
            window.samples &&
            window.samples.length % 12 === 0 &&
            !gl.getQuery(timing.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)
          ) {
            query = gl.createQuery();
            gl.beginQuery(timing.TIME_ELAPSED_EXT, query);
          }
        }
        const start = main ? performance.now() : 0;
        const result = render.call(this, scene, camera);
        if (query) {
          gl.endQuery(timing.TIME_ELAPSED_EXT);
          queries.push({ id: query, output: window.gpuTimes });
        }
        if (main) {
          window.activeScene = scene;
          window.currentPose = {
            position: camera.position.toArray(),
            rotation: camera.quaternion.toArray(),
            projection: camera.projectionMatrix.toArray(),
          };
          window.samples?.push([
            start,
            performance.now() - start,
            r.info.render.calls,
            r.info.render.triangles,
            r.info.memory.geometries,
            r.info.memory.textures,
          ]);
          if (window.takeFrame) {
            const resolve = window.takeFrame;
            window.takeFrame = null;
            resolve(r.domElement.toDataURL("image/jpeg", 0.91).split(",")[1]);
          }
        }
        return result;
      };
    });
  }, profile);
  const started = performance.now();
  const resp = await page.goto(
    new URL("/maps/realworld-simulation", origin).href,
  );
  const match = (await resp.text()).match(/\\"b\\":\\"([^"\\]+)/);
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 65000 });
  const startupMs = Math.round(performance.now() - started);
  const field = page.getByLabel("Rendering profile", { exact: true });
  if (!(await field.isVisible()))
    await page.getByText("Layers & graphics", { exact: true }).click();
  await field.selectOption(profile);
  for (const [scene, coord, mode, hour, weather] of scenes) {
    if (list && !list.includes(scene)) continue;
    await page.evaluate(() => {
      window.fixedPose = null;
    });
    const location = coord.join(",");
    const search = page.getByLabel("Find a location", { exact: true });
    await search.fill(location);
    await search.press("Enter");
    const at = performance.now();
    await page.getByRole("button", { name: location, exact: true }).click();
    await page.waitForFunction(
      (x) => document.querySelector(".rw-world")?.dataset.sceneCenter === x,
      location,
    );
    const actualMode = phase === "after" && mode === "Walk" ? "Overview" : mode;
    await page.getByRole("button", { name: actualMode, exact: true }).click();
    await page.getByLabel("Weather", { exact: true }).selectOption(weather);
    await page.getByLabel("Time of day", { exact: true }).fill(String(hour));
    await page.getByRole("button", { name: "Hide panel", exact: true }).click();
    await page.waitForFunction(() => !!window.currentPose);
    const acquireMs = Math.round(performance.now() - at);
    await page.waitForTimeout(2400);
    const naturalPose = await page.evaluate(() => window.currentPose);
    if (scene === "residential") {
      const natural = await page.evaluate(
        () =>
          new Promise((resolve) => {
            window.takeFrame = resolve;
          }),
      );
      await writeFile(
        join(output, phase, "residential-live-chase.jpg"),
        Buffer.from(natural, "base64"),
      );
    }
    if (phase === "before" && !process.env.REUSE_POSES) {
      poses[scene] = await page.evaluate(() => window.currentPose);
      if (scene === "fuller-bridge" || scene === "fuller-oblique") {
        // Local metric coordinate system. Frame the mapped river crossing from the south.
        const camera = new PerspectiveCamera();
        if (scene === "fuller-oblique") {
          camera.position.set(-36, 6.0, 38);
          camera.lookAt(-21, 3, 0);
        } else {
          camera.position.set(0, 60, 65);
          camera.lookAt(-13, 0, 0);
        }
        poses[scene].position = camera.position.toArray();
        poses[scene].rotation = camera.quaternion.toArray();
      }
      if (scene === "main-storefront") {
        // Inspect the atlas face associated with Vault of Midnight in both releases.
        const camera = new PerspectiveCamera();
        camera.position.set(52.1, 3.1, -29.3);
        camera.lookAt(44.864, 3.788, -31.522);
        poses[scene].position = camera.position.toArray();
        poses[scene].rotation = camera.quaternion.toArray();
      }
    }
    await page.evaluate((p) => {
      window.fixedPose = p;
    }, poses[scene]);
    await page.waitForFunction(
      (p) => JSON.stringify(window.currentPose) === JSON.stringify(p),
      poses[scene],
    );
    const sample = await page.evaluate(async () => {
      window.gpuTimes = [];
      window.samples = [];
      await new Promise((r) => setTimeout(r, 2500));
      const rows = window.samples;
      window.samples = null;
      if (rows.length < 2) throw new Error("No rendered samples");
      const stat = (values, q) =>
        +values
          .toSorted((a, b) => a - b)
          [Math.ceil(q * values.length) - 1].toFixed(2);
      const elapsed = rows.at(-1)[0] - rows[0][0],
        frames = rows.slice(1).map(([t], i) => t - rows[i][0]);
      const resources = performance
        .getEntriesByType("resource")
        .filter(
          (r) =>
            r.name.includes("/realworld/") ||
            r.name.includes("/api/realworld/"),
        );
      const slowest = frames
        .toSorted((a, b) => b - a)
        .slice(0, Math.ceil(frames.length * 0.01));
      const onePercentLowFps =
        (1000 * slowest.length) /
        slowest.reduce((sum, duration) => sum + duration, 0);
      const data = { ...document.querySelector(".rw-world").dataset };
      const [ex, , ez] = window.currentPose.position;
      let groundAtEye = null;
      const loadedTreeInstances = [];
      window.activeScene.traverse((mesh) => {
        if (mesh.name === "trees" && mesh.isInstancedMesh)
          loadedTreeInstances.push(mesh.count);
        if (mesh.name !== "terrain" || !mesh.isMesh || groundAtEye !== null)
          return;
        const p = mesh.geometry.attributes.position,
          idx = mesh.geometry.index;
        const get = (i) => (idx ? idx.getX(i) : i);
        for (let i = 0; i < (idx?.count ?? p.count); i += 3) {
          const a = get(i),
            b = get(i + 1),
            c = get(i + 2);
          const ax = p.getX(a),
            az = p.getZ(a),
            bx = p.getX(b),
            bz = p.getZ(b),
            cx = p.getX(c),
            cz = p.getZ(c);
          const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
          if (Math.abs(det) < 1e-10) continue;
          const u = ((bz - cz) * (ex - cx) + (cx - bx) * (ez - cz)) / det,
            v = ((cz - az) * (ex - cx) + (ax - cx) * (ez - cz)) / det;
          if (u >= 0 && v >= 0 && u + v <= 1) {
            groundAtEye = +(
              u * p.getY(a) +
              v * p.getY(b) +
              (1 - u - v) * p.getY(c)
            ).toFixed(3);
            break;
          }
        }
      });
      return {
        groundAtEye,
        loadedTreeInstances,
        surfaceSource:
          document
            .querySelector(".rw-credits")
            ?.textContent.match(
              /(Ann Arbor archive.{0,100}?)(?=\d+ (?:tagged|surveyed|building))/,
            )?.[1] ?? null,
        frames: rows.length,
        renderer: window.deviceModel,
        gpuMainDrawMs: window.gpuTimes.length
          ? {
              samples: window.gpuTimes.length,
              p50: stat(window.gpuTimes, 0.5),
              p95: stat(window.gpuTimes, 0.95),
            }
          : null,
        onePercentLowFps: +onePercentLowFps.toFixed(1),
        renderFps: +((1000 * (rows.length - 1)) / elapsed).toFixed(1),
        intervalMs: {
          p50: stat(frames, 0.5),
          p90: stat(frames, 0.9),
          p95: stat(frames, 0.95),
          p99: stat(frames, 0.99),
          max: stat(frames, 1),
        },
        cpuSubmitP95Ms: stat(
          rows.map((x) => x[1]),
          0.95,
        ),
        drawsMedian: stat(
          rows.map((x) => x[2]),
          0.5,
        ),
        trianglesMedian: stat(
          rows.map((x) => x[3]),
          0.5,
        ),
        geometries: rows.at(-1)[4],
        textures: rows.at(-1)[5],
        heapBytes: performance.memory?.usedJSHeapSize ?? null,
        resourceEntries: resources.length,
        encodedBytes: resources.reduce((a, r) => a + r.encodedBodySize, 0),
        maxResourceMs: Math.round(
          Math.max(0, ...resources.map((r) => r.duration)),
        ),
        population: { ...document.querySelector("[data-vehicles]")?.dataset },
        data,
      };
    });
    const jpg = await page.evaluate(
      () =>
        new Promise((r) => {
          window.takeFrame = r;
        }),
    );
    await writeFile(
      join(output, phase, scene + ".jpg"),
      Buffer.from(jpg, "base64"),
    );
    if (
      phase === "after" &&
      scene === "residential" &&
      sample.groundAtEye !== null
    ) {
      const baseline = JSON.parse(
        await readFile(join(output, "before", "metrics.json"), "utf8"),
      );
      const old = baseline.results.find((row) => row.scene === scene);
      if (old?.groundAtEye != null) {
        const adjusted = structuredClone(poses[scene]);
        adjusted.position[1] += sample.groundAtEye - old.groundAtEye;
        await page.evaluate((p) => {
          window.fixedPose = p;
        }, adjusted);
        await page.waitForFunction(
          (p) => JSON.stringify(window.currentPose) === JSON.stringify(p),
          adjusted,
        );
        const corrected = await page.evaluate(
          () =>
            new Promise((resolve) => {
              window.takeFrame = resolve;
            }),
        );
        await writeFile(
          join(output, phase, "residential-ground-relative.jpg"),
          Buffer.from(corrected, "base64"),
        );
      }
    }
    results.push({
      scene,
      coord,
      mode: actualMode,
      hour,
      weather,
      acquireMs,
      ...sample,
      naturalPose,
    });
    await page.getByRole("button", { name: "Show panel", exact: true }).click();
    if (phase === "before")
      await writeFile(posesFile, JSON.stringify(poses, null, 2) + "\n");
    await writeFile(
      join(output, phase, "metrics.json"),
      JSON.stringify(
        {
          phase,
          buildId: match?.[1],
          profile,
          browser: browser.version(),
          startupMs,
          results,
          errors,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      scene,
      sample.renderFps,
      sample.intervalMs.p95,
      sample.drawsMedian,
    );
  }
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  await browser.close();
}
