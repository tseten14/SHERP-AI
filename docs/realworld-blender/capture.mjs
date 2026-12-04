import { chromium } from "playwright";
import * as THREE from "three";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const [phase, origin, folder] = process.argv.slice(2);
if (!["before", "after"].includes(phase) || !origin || !folder) {
  throw Error(
    "Pass before|after, a loopback origin, and the output directory.",
  );
}
const url = new URL(origin);
if (
  url.protocol !== "http:" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
)
  throw Error("Use a local test server for captured sign-in and playback.");
const out = folder + "/" + phase;
await mkdir(out, { recursive: true });
const posesFile = folder + "/poses.json";
const poses =
  phase === "after" && process.env.ONLY !== "thompson-drive"
    ? JSON.parse(await readFile(posesFile, "utf8"))
    : {};
const browser = await chromium.launch({
  headless: true,
  args:
    process.env.DRIVER === "software"
      ? ["--enable-unsafe-swiftshader"]
      : [
          "--enable-gpu",
          "--use-gl=angle",
          "--use-angle=metal",
          "--enable-precise-memory-info",
        ],
});
const errors = [];
const results = [];

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const account = {
    username: process.env.SHERPAI_GATE_USER,
    password: process.env.SHERPAI_GATE_PASSWORD,
  };
  const login = await context.request.post(origin + "/api/login", {
    form: account,
    headers: { Accept: "application/json" },
  });
  if (!login.ok()) throw Error("Could not sign in to the local QA account.");
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /THREE|shader|WebGL/i.test(message.text())
    )
      errors.push(message.text().slice(0, 1400));
  });
  await page.addInitScript(() => {
    localStorage.setItem("sherpai.realworld.graphics", "Balanced");
    performance.setResourceTimingBufferSize(4096);
    window.captureTrace = { rows: [], sampling: false };
    const events = new EventTarget();
    window.__THREE_DEVTOOLS__ = events;
    events.addEventListener("observe", ({ detail: renderer }) => {
      if (
        !renderer.isWebGLRenderer ||
        !renderer.domElement?.matches(".rw-world")
      )
        return;
      const trace = window.captureTrace;
      const gl = renderer.getContext();
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      trace.device = gl.getParameter(
        ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
      );
      const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
      const pending = [];
      const hooked = new WeakSet();
      const draw = renderer.render;

      renderer.render = function (scene, camera) {
        if (
          renderer.getRenderTarget() ||
          !camera.isPerspectiveCamera ||
          !scene.isScene
        )
          return draw.call(this, scene, camera);
        if (!hooked.has(camera)) {
          hooked.add(camera);
          const aim = camera.lookAt;
          camera.lookAt = function (...args) {
            const result = aim.apply(this, args);
            if (trace.fixed) {
              this.position.fromArray(trace.fixed.position);
              this.quaternion.fromArray(trace.fixed.rotation);
              this.projectionMatrix.fromArray(trace.fixed.projection);
              this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
              this.updateMatrixWorld(true);
            }
            return result;
          };
        }
        if (trace.fixed) {
          camera.position.fromArray(trace.fixed.position);
          camera.quaternion.fromArray(trace.fixed.rotation);
          camera.projectionMatrix.fromArray(trace.fixed.projection);
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
          camera.updateMatrixWorld(true);
        }
        const start = performance.now();
        let query;
        if (timer && trace.sampling) {
          while (
            pending.length &&
            gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)
          ) {
            const old = pending.shift();
            const elapsed = gl.getQueryParameter(old.query, gl.QUERY_RESULT);
            if (
              !gl.getParameter(timer.GPU_DISJOINT_EXT) &&
              old.rows === trace.rows
            )
              old.sample.gpuMs = elapsed / 1e6;
            gl.deleteQuery(old.query);
          }
          if (
            trace.rows.length % 10 === 0 &&
            !gl.getQuery(timer.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)
          ) {
            query = gl.createQuery();
            gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
          }
        }
        const result = draw.call(this, scene, camera);
        const row = {
          time: start,
          cpuMs: performance.now() - start,
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
        };
        if (query) {
          gl.endQuery(timer.TIME_ELAPSED_EXT);
          pending.push({ query, sample: row, rows: trace.rows });
        }
        if (trace.sampling) trace.rows.push(row);
        trace.pose = {
          position: camera.position.toArray(),
          rotation: camera.quaternion.toArray(),
          projection: camera.projectionMatrix.toArray(),
        };
        if (trace.take) {
          const resolve = trace.take;
          trace.take = null;
          resolve(
            renderer.domElement.toDataURL("image/jpeg", 0.92).split(",")[1],
          );
        }
        return result;
      };
    });
  });
  const canvas = page.locator(".rw-world[data-ready=true]");
  const startup = Date.now();
  await page.goto(origin + "/maps/realworld-simulation", {
    waitUntil: "domcontentloaded",
  });
  await canvas.waitFor({ timeout: 65000 });
  await page.waitForFunction(() => window.captureTrace.pose, {
    timeout: 30000,
  });
  const sceneReadyMs = Date.now() - startup;
  const traffic = page.getByRole("button", {
    name: "Traffic & Pedestrians",
    exact: true,
  });
  if ((await traffic.getAttribute("aria-pressed")) === "true")
    await traffic.click();

  const cameras = page.getByLabel("Camera", { exact: true });
  if (!(await cameras.isVisible()))
    await page.getByText("Scenario controls", { exact: true }).click();
  await page.getByLabel("Weather", { exact: true }).selectOption("clear");
  await page.getByLabel("Time of day", { exact: true }).fill("14");
  const views = [
    ["thompson-chase", "Chase"],
    ["thompson-driver", "Driver view"],
    ["thompson-surface", "Driver view"],
    ["thompson-aerial", "Overhead"],
    ["thompson-vehicle", "Cinematic"],
    ["residential", "Chase"],
    ["thompson-drive", "Chase"],
  ];
  if (!process.env.ONLY?.includes("thompson-drive")) views.pop();
  if (process.env.ONLY) {
    const selected = process.env.ONLY.split(",");
    for (let i = views.length - 1; i >= 0; i--)
      if (!selected.includes(views[i][0])) views.splice(i, 1);
  }
  for (const [name, camera] of views) {
    await page.evaluate(() => {
      window.captureTrace.fixed = null;
    });
    if (name === "residential") {
      const coordinates = "-83.7328,42.2677";
      await page
        .getByLabel("Find a location", { exact: true })
        .fill(coordinates);
      await page.getByLabel("Find a location", { exact: true }).press("Enter");
      await page
        .getByRole("button", { name: coordinates, exact: true })
        .click();
      await page.waitForFunction(
        (coord) =>
          document.querySelector(".rw-world")?.dataset.sceneCenter === coord,
        coordinates,
      );
    }
    await cameras.selectOption(camera);
    await page.waitForTimeout(1000);
    const moving = name === "thompson-drive";
    if (phase === "before" && !moving) {
      poses[name] = await page.evaluate(() => window.captureTrace.pose);
      if (name === "thompson-surface") {
        const pose = poses[name];
        const position = new THREE.Vector3().fromArray(pose.position);
        const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(
          new THREE.Quaternion().fromArray(pose.rotation),
        );
        facing.y = 0;
        facing.normalize();
        const rig = new THREE.PerspectiveCamera();
        rig.position.copy(position).addScaledVector(facing, 2);
        rig.position.y -= 0.55;
        rig.lookAt(
          rig.position
            .clone()
            .addScaledVector(facing, 3)
            .add(new THREE.Vector3(0, -0.65, 0)),
        );
        pose.position = rig.position.toArray();
        pose.rotation = rig.quaternion.toArray();
      }
      await writeFile(posesFile, JSON.stringify(poses, null, 2) + "\n");
    }
    if (!moving)
      await page.evaluate((pose) => {
        window.captureTrace.fixed = pose;
      }, poses[name]);
    else {
      const points = [
        [-83.7407296, 42.2765008],
        [-83.7406967, 42.2751201],
      ];
      const length = 153.6;
      const journey = {
        points,
        offsets: [0, length],
        seconds: 44,
        km: length / 1000,
        turns: [
          {
            begin_shape_index: 0,
            instruction: "Head south on South State Street.",
            time: 44,
          },
          {
            begin_shape_index: 1,
            instruction: "Arrive at Michigan Union.",
            time: 0,
          },
        ],
      };
      await page.route("**/api/map/route?*", (route) =>
        route.fulfill({ json: { routes: [journey] } }),
      );
      for (const [label, point] of [
        ["Origin", points[0]],
        ["Destination", points[1]],
      ]) {
        const coord = point.join(",");
        const input = page.getByLabel(label, { exact: true });
        await input.fill(coord);
        await input.press("Enter");
        await page.getByRole("button", { name: coord, exact: true }).click();
      }
      await page.getByRole("button", { name: "Calculate route" }).click();
      await page.getByLabel("Playback speed").selectOption("1");
    }
    await page.waitForTimeout(850);
    await page.evaluate(() => {
      const trace = window.captureTrace;
      trace.rows = [];
      trace.sampling = true;
    });
    const start = await canvas.getAttribute("data-coordinates");
    if (moving) {
      await page
        .getByRole("button", { name: "Start route", exact: true })
        .click();
      await page.waitForTimeout(3000);
      await page.getByLabel("Playback speed").selectOption("4");
      await page.waitForTimeout(3700);
      await page.getByRole("button", { name: "Pause", exact: true }).click();
    } else await page.waitForTimeout(2500);
    const end = await canvas.getAttribute("data-coordinates");
    if (moving && (!start || !end || start === end))
      throw Error("The route-playback trace did not move the player.");
    const sample = await page.evaluate(async () => {
      const trace = window.captureTrace;
      trace.sampling = false;
      const jpg = await new Promise((resolve) => {
        trace.take = resolve;
      });
      return {
        jpg,
        device: trace.device,
        rows: trace.rows,
        heap: performance.memory?.usedJSHeapSize,
        resources: performance
          .getEntriesByType("resource")
          .filter((entry) => entry.name.includes("/realworld/"))
          .map((entry) => ({
            url: new URL(entry.name).pathname,
            ms: entry.duration,
            encoded: entry.encodedBodySize,
          })),
        center: document.querySelector(".rw-world")?.dataset.sceneCenter,
      };
    });
    await writeFile(
      out + "/" + name + ".jpg",
      Buffer.from(sample.jpg, "base64"),
    );
    delete sample.jpg;
    const stat = (values, q) =>
      values.length
        ? [...values]
            .sort((a, b) => a - b)
            .at(Math.floor((values.length - 1) * q))
        : null;
    const intervals = sample.rows
      .slice(1)
      .map((row, i) => row.time - sample.rows[i].time);
    const count = sample.rows.length;
    const data = {
      name,
      camera,
      ...(moving ? { start, end } : {}),
      center: sample.center,
      renderer: sample.device,
      frames: count,
      fps: (1000 * intervals.length) / intervals.reduce((a, b) => a + b, 0),
      minimumOneFrameFps: 1000 / Math.max(...intervals),
      p95Ms: stat(intervals, 0.95),
      p99Ms: stat(intervals, 0.99),
      drawMedian: stat(
        sample.rows.map((row) => row.calls),
        0.5,
      ),
      triangleMedian: stat(
        sample.rows.map((row) => row.triangles),
        0.5,
      ),
      renderCpuMedianMs: stat(
        sample.rows.map((row) => row.cpuMs),
        0.5,
      ),
      gpuMedianMs: stat(
        sample.rows.flatMap((row) => (row.gpuMs ? [row.gpuMs] : [])),
        0.5,
      ),
      geometries: sample.rows.at(-1)?.geometries,
      textures: sample.rows.at(-1)?.textures,
      heap: sample.heap,
      resources: sample.resources,
    };
    results.push(data);
    console.log(
      name,
      data.renderer,
      data.fps.toFixed(1),
      data.p95Ms,
      data.drawMedian,
    );
    await writeFile(
      out + "/metrics.json",
      JSON.stringify({ phase, sceneReadyMs, results, errors }, null, 2) + "\n",
    );
  }
} finally {
  await browser.close();
}
if (errors.length) throw Error(errors.join("\n"));
