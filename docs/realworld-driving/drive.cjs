const { chromium } = require(process.cwd() + "/node_modules/@playwright/test");
const { writeFileSync } = require("node:fs");
const [url, output, count = "1", preview] = process.argv.slice(2);
const origin = new URL(url);
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1")
  throw Error("Use a loopback production server.");
const speed = process.env.SHERPAI_DRIVE_RATE ?? "2";
const profile = process.env.SHERPAI_DRIVE_PROFILE ?? "Balanced";
const radius = process.env.SHERPAI_DRIVE_RADIUS ?? "250";
const weather = process.env.SHERPAI_DRIVE_WEATHER ?? "clear";
const hour = process.env.SHERPAI_DRIVE_HOUR ?? "14";
const skipReflection = process.env.SHERPAI_DRIVE_SKIP_REFLECTION === "1";
const coldShaders = process.env.SHERPAI_DRIVE_COLD_SHADERS === "1";
const coords = [
  [-83.7486026, 42.2795872],
  [-83.7473533, 42.2795404],
  [-83.745146, 42.2794791],
  [-83.7440528, 42.279437],
  [-83.740814, 42.2793445],
];
const fast = process.env.SHERPAI_DRIVE_FAST === "1";
if (fast) {
  const { DatabaseSync } = require("node:sqlite");
  const archive = new DatabaseSync("apps/web/map-data/ann-arbor.mbtiles", {
    readOnly: true,
  });
  const { feature } = archive
    .prepare("SELECT feature FROM objects WHERE id=?")
    .get("osm/way/441398309");
  coords.splice(0, coords.length, ...JSON.parse(feature).geometry.coordinates);
  archive.close();
}
const turn = !fast && process.env.SHERPAI_DRIVE_TURN === "1";
if (turn)
  coords.push(
    [-83.740782, 42.27819],
    [-83.74074, 42.27675],
    [-83.74071, 42.27568],
  );
const offsets = [0];
for (let i = 1; i < coords.length; i++)
  offsets.push(
    offsets.at(-1) +
      Math.hypot(
        (coords[i][0] - coords[i - 1][0]) * 82300,
        (coords[i][1] - coords[i - 1][1]) * 111195,
      ),
  );
(async () => {
  const args = ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"];
  if (coldShaders) args.push("--disable-gpu-shader-disk-cache");
  const browser = await chromium.launch({ headless: true, args });
  const result = {
    fast,
    turn,
    camera: process.env.CAM || "Chase",
    browser: browser.version(),
    speed,
    profile,
    radius,
    weather,
    hour,
    skipReflection,
    coldShaders,
    runs: [],
  };
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      storageState: "apps/web/tests/.auth/user.json",
    });
    page.setDefaultTimeout(30000);
    await page.addInitScript(
      ({ skipReflection }) => {
        const events = new EventTarget();
        window.__THREE_DEVTOOLS__ = events;
        events.addEventListener("observe", ({ detail: renderer }) => {
          if (
            !renderer.isWebGLRenderer ||
            !renderer.domElement.matches(".rw-world")
          )
            return;
          const draw = renderer.render;
          renderer.render = function (scene, camera) {
            const target = this.getRenderTarget();
            const mirror =
              target?.width === 320 &&
              target?.height === 180 &&
              camera.layers.mask === 4;
            if (mirror && skipReflection) return;
            window.driveInfo = this.info;
            if (!window.drivingDraws) return draw.call(this, scene, camera);
            const start = performance.now();
            const programsBefore = this.info.programs.length;
            const result = draw.call(this, scene, camera);
            const duration = performance.now() - start;
            if (duration > 22)
              window.drivingDraws.push({
                at: start - window.drivingT0,
                ms: duration,
                programsBefore,
                programsAfter: this.info.programs.length,
                kind: mirror ? "reflection" : target ? "offscreen" : "main",
              });
            return result;
          };
        });
      },
      { skipReflection },
    );
    await page.route("**/api/map/route?*", (route) =>
      route.fulfill({
        json: {
          routes: [
            {
              points: coords,
              offsets,
              seconds: fast ? offsets.at(-1) / 18 : turn ? 70 : 38,
              km: offsets.at(-1) / 1000,
              turns: [
                {
                  begin_shape_index: 0,
                  instruction: fast
                    ? "Follow Dexter Ann Arbor Road."
                    : "Head east on East Liberty Street.",
                  time: 38,
                },
                ...(turn
                  ? [
                      {
                        begin_shape_index: 4,
                        instruction: "Turn right onto South State Street",
                        time: 30,
                      },
                    ]
                  : []),
              ],
            },
          ],
        },
      }),
    );
    for (let i = 0; i < Number(count); i++) {
      await page.goto(url + "/maps/realworld-simulation");
      const canvas = page.locator("canvas.rw-world");
      await page.getByLabel("Scene radius").selectOption(radius);
      await page.waitForFunction(
        (value) =>
          document.querySelector("canvas.rw-world")?.dataset.sceneRadius ===
          value,
        radius,
      );
      for (const [label, point] of [
        ["Origin", coords[0]],
        ["Destination", coords.at(-1)],
      ]) {
        const field = page.getByLabel(label, { exact: true });
        await field.fill(point.join(","));
        await field.press("Enter");
        await page
          .getByRole("button", { name: point.join(","), exact: true })
          .click();
      }
      await page.getByRole("button", { name: "Calculate route" }).click();
      await page.waitForFunction(
        ({ origin, radius }) => {
          const [lon, lat] = (
            document.querySelector("canvas.rw-world")?.dataset.sceneCenter ?? ""
          )
            .split(",")
            .map(Number);
          return (
            Math.max(
              Math.abs(lon - origin[0]) * 82300,
              Math.abs(lat - origin[1]) * 111195,
            ) <
            Number(radius) - 5
          );
        },
        { origin: coords[0], radius },
      );
      await page
        .getByRole("combobox", { name: "Rendering profile" })
        .selectOption(profile);
      await page.getByLabel("Weather", { exact: true }).selectOption(weather);
      await page.getByLabel("Time of day", { exact: true }).fill(hour);
      await page.getByLabel("Playback speed").selectOption(speed);
      if (turn) {
        await page
          .getByLabel("Camera", { exact: true })
          .selectOption(process.env.CAM || "Chase");
        await page
          .getByRole("button", { name: "Traffic & Pedestrians" })
          .click();
      }
      await page.waitForTimeout(turn ? 1100 : 700);
      await page.evaluate(() => {
        const cvs = document.querySelector("canvas.rw-world");
        const gl = cvs.getContext("webgl2");
        const ext = gl?.getExtension("WEBGL_debug_renderer_info");
        const frames = [],
          centers = [],
          long = [];
        const t0 = (window.drivingT0 = performance.now());
        window.drivingDraws = [];
        let last = 0,
          id = 0,
          center = "";
        const next = (t) => {
          const name = cvs.dataset.sceneCenter;
          if (name !== center) {
            center = name;
            centers.push({
              at: t - t0,
              name,
              acquire: +cvs.dataset.acquireMs,
              mesh: +cvs.dataset.meshMs,
            });
          }
          if (last)
            frames.push({
              at: t - t0,
              ms: t - last,
              center,
              cpu: +cvs.dataset.stepMs,
              geometry: window.driveInfo?.memory.geometries,
              textures: window.driveInfo?.memory.textures,
              programs: window.driveInfo?.programs.length,
            });
          last = t;
          id = requestAnimationFrame(next);
        };
        const observer = new PerformanceObserver((list) =>
          long.push(
            ...list.getEntries().map((e) => ({
              at: e.startTime - t0,
              ms: e.duration,
              blocking: e.blockingDuration,
              scripts: e.scripts.map((s) => ({
                name: s.sourceFunctionName,
                ms: s.duration,
                url: s.sourceURL?.split("/").at(-1),
              })),
            })),
          ),
        );
        observer.observe({ type: "long-animation-frame" });
        id = requestAnimationFrame(next);
        window.endDrivingSample = () => {
          cancelAnimationFrame(id);
          observer.disconnect();
          return {
            frames,
            centers,
            long,
            draws: window.drivingDraws,
            renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
          };
        };
      });
      await page.getByRole("button", { name: "Start route" }).click();
      if (turn && process.env.CAPTURE) {
        for (let k = 0; k < 110; k++) {
          if (await page.getByText("Arrived", { exact: true }).count()) break;
          await page.screenshot({
            path: output + "-" + String(k).padStart(3, "0") + ".jpg",
            quality: 84,
          });
          await page.waitForTimeout(175);
        }
      }
      await page
        .getByText("Arrived", { exact: true })
        .waitFor({ timeout: 70000 });
      const run = await page.evaluate(() => window.endDrivingSample());
      const sorted = run.frames.map((f) => f.ms).sort((a, b) => a - b);
      const p = (k) => sorted[Math.ceil(sorted.length * k) - 1];
      run.summary = {
        n: sorted.length,
        centers: run.centers.length,
        p50: p(0.5),
        p95: p(0.95),
        p99: p(0.99),
        max: sorted.at(-1),
        over33: sorted.filter((v) => v > 33).length,
        over50: sorted.filter((v) => v > 50).length,
        over100: sorted.filter((v) => v > 100).length,
      };
      result.runs.push(run);
      if (preview && i === 0) {
        const timeline = page.getByLabel("Route progress");
        await timeline.focus();
        await timeline.press("Home");
        await page.waitForFunction(
          () =>
            Number(
              document.querySelector("canvas.rw-world")?.dataset.guidanceArrows,
            ) > 0,
        );
        await page.waitForTimeout(800);
        await page.screenshot({ path: preview });
      }
      writeFileSync(output, JSON.stringify(result, null, 2));
      console.log(
        JSON.stringify({
          renderer: run.renderer,
          ...run.summary,
          centersAt: run.centers.map((x) => Math.round(x.at)),
        }),
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
