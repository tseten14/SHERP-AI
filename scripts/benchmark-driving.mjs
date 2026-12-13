import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [out, ...modes] = process.argv.slice(2);
const origin = process.env.PLATFORM_PROBE_ORIGIN || "http://127.0.0.1:3280";
if (
  !out ||
  !modes.length ||
  modes.some(
    (mode) =>
      ![
        "offline",
        "offline-route",
        "offline-replay",
        "balanced",
        "plus",
        "world",
        "offline-busy",
        "offline-interactions",
      ].includes(mode),
  ) ||
  !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)
)
  throw Error(
    "Use a loopback production build and pass an output directory and modes",
  );
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: [
    "--enable-gpu",
    "--use-gl=angle",
    "--use-angle=metal",
    "--enable-precise-memory-info",
  ],
});

// Instrument only this test context. Never drain the GPU pipeline for timing.
function install({ profile, replay }) {
  if (profile) localStorage.setItem("sherpai.realworld.graphics", profile);
  localStorage.setItem("openworld.time", "day");
  localStorage.setItem("openworld.weather", "clear");
  // Bind before the first scene is ready. For comparison replays the physics
  // clock waits for recording, then takes exactly one step per frame. The
  // ordinary route and endurance probes use the unmodified wall clock.
  if (profile) {
    function bindClock() {
      const canvas = document.querySelector("canvas.rw-world");
      if (!canvas) return;
      const key = Object.keys(canvas).find((k) =>
        k.startsWith("__reactFiber$"),
      );
      for (let fiber = canvas[key]; fiber; fiber = fiber.return) {
        for (let hook = fiber.memoizedState; hook; hook = hook.next) {
          const engine = hook.memoizedState?.current;
          if (!engine?.clock?.advance || !engine.view?.renderer) continue;
          const clock = engine.clock,
            advance = clock.advance;
          clock.advance = function (...args) {
            if (replay) {
              if (!window.samples) return 0;
              args[0] = 1 / 60;
            }
            const start = performance.now();
            const result = advance.apply(this, args);
            window.samples?.updates.push(performance.now() - start);
            if (replay && window.samples.updates.length % 60 === 0) {
              const { x, z, yaw } = engine.pose;
              window.samples.route.push([engine.routeClock, x, z, yaw]);
            }
            return result;
          };
          window.attach(engine.view.renderer);
          window.drive = engine;
          return;
        }
      }
    }
    function findClock() {
      bindClock();
      if (!window.drive) requestAnimationFrame(findClock);
    }
    requestAnimationFrame(findClock);
  }
  performance.setResourceTimingBufferSize(4000);
  const observed = new EventTarget();
  window.__THREE_DEVTOOLS__ = observed;
  const hooked = new WeakSet();
  window.attach = (r) => {
    if (!r?.isWebGLRenderer || hooked.has(r)) return;
    hooked.add(r);
    const gl = r.getContext(),
      timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const model = gl.getExtension("WEBGL_debug_renderer_info");
    const render = r.render;
    const pending = [];
    r.render = function (scene, camera) {
      const s = window.samples;
      if (
        !s ||
        r.getRenderTarget() ||
        !camera.isPerspectiveCamera ||
        !scene.isScene ||
        scene.children.length < 6
      )
        return render.apply(this, arguments);
      if (!s.device) {
        s.device = gl.getParameter(
          model?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
        );
        s.size = [gl.drawingBufferWidth, gl.drawingBufferHeight];
      }
      while (
        pending.length &&
        gl.getQueryParameter(pending[0].q, gl.QUERY_RESULT_AVAILABLE)
      ) {
        const { q, target } = pending.shift();
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT))
          target.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
      const q =
        timer && s.rows.length % 11 === 0 && pending.length < 6
          ? gl.createQuery()
          : null;
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      const start = performance.now();
      const result = render.apply(this, arguments);
      const elapsed = performance.now() - start;
      if (q) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending.push({ q, target: s });
      }
      s.rows.push([
        start,
        elapsed,
        r.info.render.calls,
        r.info.render.triangles,
      ]);
      return result;
    };
  };
  observed.addEventListener("observe", ({ detail }) => window.attach(detail));
}

function summary(s) {
  const p = (a, q = 0.5) =>
    a.length
      ? +a.toSorted((a, b) => a - b)[Math.ceil(a.length * q) - 1].toFixed(3)
      : null;
  const avg = (a) => a.reduce((t, n) => t + n, 0) / a.length;
  const frames = s.rows.slice(1).map(([t], i) => t - s.rows[i][0]);
  const slow = frames
    .toSorted((a, b) => b - a)
    .slice(0, Math.ceil(frames.length * 0.01));
  return {
    frames: frames.length,
    fps: +(1000 / avg(frames)).toFixed(2),
    low: +(1000 / avg(slow)).toFixed(2),
    meanMs: +avg(frames).toFixed(3),
    p95: p(frames, 0.95),
    max: p(frames, 1),
    hitches: frames.filter((t) => t > 33.5).length,
    renderMedian: p(s.rows.map((x) => x[1])),
    renderP95: p(
      s.rows.map((x) => x[1]),
      0.95,
    ),
    calls: p(s.rows.map((x) => x[2])),
    triangles: p(s.rows.map((x) => x[3])),
    updateP95: p(s.updates, 0.95),
    gpuP95: p(s.gpu, 0.95),
  };
}

async function measure(page, cdp, label, ms, action) {
  const cpu = async () =>
    Object.fromEntries(
      (await cdp.send("Performance.getMetrics")).metrics.map((m) => [
        m.name,
        m.value,
      ]),
    );
  const before = await cpu();
  await page.evaluate(
    () => (window.samples = { rows: [], gpu: [], updates: [], route: [] }),
  );
  if (action) await action();
  else await page.waitForTimeout(ms);
  const after = await cpu();
  const s = await page.evaluate(() => {
    const result = window.samples;
    window.samples = null;
    result.heap = performance.memory?.usedJSHeapSize;
    result.assets = performance
      .getEntriesByType("resource")
      .filter(
        (e) =>
          e.name.includes("/realworld/") ||
          e.name.includes("/gaming-simulation/"),
      )
      .map((e) => [
        new URL(e.name).pathname,
        Math.round(e.duration),
        e.transferSize,
      ]);
    return result;
  });
  if (s.rows.length < 2) throw Error("No perspective draws for " + label);
  if (process.env.COLLECT_HEAP === "1") {
    await cdp.send("HeapProfiler.collectGarbage");
    s.retained = (await cpu()).JSHeapUsedSize;
  }
  const result = {
    label,
    retainedMiB: s.retained ? Math.round(s.retained / 1048576) : undefined,
    device: s.device,
    size: s.size,
    ...summary(s),
    heapMiB: Math.round(s.heap / 1048576),
    mainBusy: +(
      (100 * (after.TaskDuration - before.TaskDuration)) /
      (after.Timestamp - before.Timestamp)
    ).toFixed(1),
  };
  console.log(JSON.stringify(result));
  await writeFile(join(out, label + ".json"), JSON.stringify({ result, ...s }));
  await page.screenshot({ path: join(out, label + ".png") });
}

// Run the actual population and playback controllers without tying the
// stress test to monitor refresh. Never mix these timings into render FPS.
function interactions(trials) {
  const engine = window.drive;
  const network = engine.view.traffic.network;
  const results = [];
  for (let trial = 0; trial < trials; trial++) {
    engine.reset();
    engine.playing = false;
    for (let i = 0; i < (119 * trial) % 660; i++) engine.tick(1 / 60);
    engine.playing = true;
    let wait = 0, longest = 0, braking = 0, emergency = false;
    let contacts = 0, near = 0, inContact = false, close = false;
    for (let frame = 0; frame < 400 * 60; frame++) {
      const before = engine.routeClock, speed = engine.speed;
      engine.tick(1 / 60);
      engine.view.focusPopulation(engine.pose.x, engine.pose.z);
      const body = engine.trafficBody();
      // overlapsEgo includes 25 cm of clearance. Remove that padding to
      // distinguish actual capsule overlap from entering the near zone.
      const bare = { ...body, radius: body.radius - 0.25 };
      let touching = false, nearby = false;
      for (const actor of network.actors) {
        if (Math.abs(actor.x - body.x) > 16 || Math.abs(actor.z - body.z) > 16) continue;
        if (network.overlapsEgo(actor, body)) {
          nearby = true;
          if (network.overlapsEgo(actor, bare)) touching = true;
        }
      }
      if (touching && !inContact) contacts++;
      if (nearby && !close) near++;
      close = nearby;
      inContact = touching;
      const hard = (speed - engine.speed) * 60 > 5;
      if (hard && !emergency) braking++;
      emergency = hard;
      wait = engine.routeClock - before < 1e-8 ? wait + 1 : 0;
      longest = Math.max(longest, wait);
      if (wait > 3600 || engine.routeClock >= engine.duration) break;
    }
    results.push({
      trial, arrived: engine.routeClock >= engine.duration,
      metres: Math.round(engine.distanceM), longestWait: +(longest / 60).toFixed(2),
      contacts, near, braking,
    });
  }
  return results;
}

async function run(mode) {
  const world = mode === "world",
    offline = mode.startsWith("offline");
  const context = await browser.newContext({
    viewport: { width: 1280, height: world ? 678 : 800 },
    baseURL: origin,
  });
  try {
    const login = await context.request.post("/api/login", {
      headers: { origin, accept: "application/json" },
      form: {
        username: process.env.SHERPAI_GATE_USER,
        password: process.env.SHERPAI_GATE_PASSWORD,
      },
    });
    await expect(login).toBeOK();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    const errors = [];
    let recordingDrive = false;
    page.on("request", (request) => {
      if (!recordingDrive) return;
      const { pathname } = new URL(request.url());
      if (
        pathname.startsWith("/realworld/") ||
        /^\/api\/(map\/route|realworld\/)/.test(pathname)
      )
        errors.push("Late asset or routing request " + pathname);
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (
        /THREE\.WebGLProgram|GL_INVALID|CONTEXT_LOST|out of memory/i.test(
          m.text(),
        )
      )
        errors.push(m.text());
    });
    const replay = mode === "offline-replay";
    await page.addInitScript(install, {
      profile: world
        ? null
        : mode === "plus" || offline
          ? "Reality+"
          : "Balanced",
      replay,
    });
    for (let i = 0; i < Number(process.env.RUNS || 1); i++) {
      const start = performance.now();
      await page.goto(
        world
          ? "/gaming-simulation/index.html?test&product=realworld&at=42.27467,-83.743153,180"
          : "/maps/realworld-simulation" + (offline ? "?driving=offline" : ""),
        { waitUntil: "domcontentloaded" },
      );
      if (world) {
        await page.waitForFunction(() => window.game?.ready, null, {
          timeout: 90000,
        });
        await page.evaluate(() => window.attach(window.game.renderer));
        await expect
          .poll(
            async () =>
              page.evaluate(() => {
                if (game.player?.vehicle) return true;
                window.postMessage(
                  { type: "sherp-travel", travel: "car" },
                  location.origin,
                );
                return false;
              }),
            { timeout: 45000 },
          )
          .toBe(true);
      } else {
        await page
          .locator("canvas.rw-world[data-ready=true]")
          .waitFor({ timeout: 90000 });
        if (offline)
          await page
            .locator("[data-prepared-ready=true]")
            .waitFor({ timeout: 120000 });
        await page
          .getByRole("button", { name: "Hide panel", exact: true })
          .click();
      }
      console.log(mode, i, "readyMs", Math.round(performance.now() - start));
      await page.waitForTimeout(2400);
      if (!world) await page.waitForFunction(() => Boolean(window.drive));
      const stress = mode === "offline-interactions";
      if (stress || replay || mode === "offline-route" || mode === "offline-busy") {
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        await button("Show panel").click();
        if (stress || mode === "offline-busy") {
          await page.evaluate(() =>
            drive.setPopulation({
              ...drive.view.population,
              maxVehicles: 96,
              maxPeople: 80,
              vehicles: 2,
              pedestrians: 2,
              parking: 2,
            }),
          );
        }
        await button("Calculate route").click();
        await expect(button("Start route")).toBeEnabled({ timeout: 30000 });
        await page
          .getByLabel("Playback speed")
          .selectOption(stress ? "1" : process.env.SPEED || "1");
        recordingDrive = true;
        await button("Start route").click();
        await button("Hide panel").click();
        if (stress) {
          const trials = Number(process.env.DRIVE_TRIALS || 6);
          if (!Number.isInteger(trials) || trials < 1 || trials > 50)
            throw Error("Set DRIVE_TRIALS between 1 and 50");
          const runs = await page.evaluate(interactions, trials);
          recordingDrive = false;
          console.table(runs);
          await writeFile(join(out, mode + i + ".json"), JSON.stringify(runs));
          expect(runs.filter((r) => !r.arrived || r.contacts)).toEqual([]);
          continue;
        }
        const arrived = page
          .locator(".rw-next")
          .filter({ hasText: "Destination reached" });
        const duration = Number(process.env.DRIVE_SECONDS || 60) * 1000;
        await measure(page, cdp, mode + i, duration, async () => {
          if (replay) {
            await page.waitForFunction(
              (count) => window.samples.updates.length >= count,
              Math.ceil(duration * 0.06),
              { timeout: duration * 4 },
            );
            return;
          }
          const start = performance.now();
          let laps = 0,
            reportAt = 0,
            lastClock = -1,
            lastMotion = start;
          while (performance.now() - start < duration) {
            await page.waitForTimeout(1000);
            const elapsed = Math.floor((performance.now() - start) / 1000);
            const snapshot = await page.evaluate(() => ({
              routeTime: +drive.routeClock.toFixed(1),
              distance: Math.round(drive.distanceM),
              heapMiB: Math.round(performance.memory.usedJSHeapSize / 1048576),
              ...drive.view.renderer.info.memory,
              ...drive.view.traffic.counts,
              frames: window.samples.rows.length,
            }));
            if (elapsed >= reportAt) {
              console.log(elapsed, JSON.stringify(snapshot));
              reportAt += 30;
            }
            if (snapshot.routeTime !== lastClock)
              lastMotion = performance.now();
            lastClock = snapshot.routeTime;
            if (performance.now() - lastMotion > 90000) {
              await page.screenshot({
                path: join(out, mode + i + "-stalled.png"),
              });
              throw Error("No route progress for 90s");
            }
            if (await arrived.isVisible()) {
              console.log(
                "arrived",
                ++laps,
                Math.round((performance.now() - start) / 1000),
              );
              await button("Show panel").click();
              await button("Restart").click();
              await button("Start route").click({ timeout: 10000 });
              await button("Hide panel").click();
            }
          }
        });
        recordingDrive = false;
      } else
        await measure(
          page,
          cdp,
          mode + i,
          Number(process.env.SAMPLE_MS || 6000),
        );
    }
    if (errors.length) throw Error(errors.join("\n"));
  } finally {
    await context.close();
  }
}
try {
  for (const mode of modes) await run(mode);
} finally {
  await browser.close();
}
