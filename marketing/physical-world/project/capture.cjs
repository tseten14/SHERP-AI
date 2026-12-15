const fs = require("node:fs"),
  { ROOT, CACHE } = process.env,
  { chromium } = require(ROOT + "/node_modules/playwright");
const mode = process.argv[2] || "drive",
  draft = process.argv.includes("draft"),
  W = draft ? 960 : 1920,
  H = (W * 9) / 16;
const url = "http://127.0.0.1:3576",
  write = (name, bytes) => fs.writeFileSync(CACHE + "/" + name, bytes);
(async () => {
  const b = await chromium.launch({
    headless: true,
    args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
  });
  try {
    const c = await b.newContext({
      baseURL: url,
      viewport: { width: 1920, height: 1080 },
    });
    const login = await c.request.post("/api/login", {
      headers: { origin: url, accept: "application/json" },
      form: {
        username: "film_editor",
        password: fs.readFileSync(CACHE + "/local-password", "utf8"),
      },
    });
    if (!login.ok()) throw Error("login " + login.status());
    const page = await c.newPage();
    page.setDefaultTimeout(75000);
    page.on("pageerror", (e) => console.log("error", e.message.slice(0, 200)));
    await page.addInitScript(() => {
      addEventListener(
        "map-drive-benchmark",
        (e) => (window.city = e.detail.map),
      );
    });
    await page.route("**/*.js*", async (route) => {
      if (
        !route
          .request()
          .url()
          .startsWith(url + "/_next/")
      )
        return route.continue();
      const response = await route.fetch();
      let body = await response.text();
      if (body.includes("this.view.draw(t)")) {
        console.log("camera attached");
        body = body.replace(
          "this.view.draw(t)",
          "window.driver=this; window.lens?.(this); this.view.draw(t)",
        );
      }
      if (body.includes("map = new ml.Map("))
        body = body.replace(
          "map = new ml.Map(",
          "window.estate = map = new ml.Map(",
        );
      if (
        body.includes("renderer.render(scene, camera)") &&
        body.includes("foreground.constant")
      ) {
        console.log("walkthrough camera");
        body = body.replace(
          "renderer.render(scene, camera)",
          `window.tour=(s,w,h)=>{
 renderer.setPixelRatio(1); renderer.setSize(w,h,false);camera.aspect=w/h;
 if(s<102){orbit=-.47+.26*(s-99);zoom=1.13-.127*(s-99);elevation=.4-.08*(s-99)}
 else if(s<103){yaw=0;zoom=1-.53*(s-102)}
 else {yaw=.06+.29*(s-103);pitch=-.08-.032*(s-103)}
 render(performance.now());return renderer.domElement.toDataURL("image/jpeg",.97).split(",")[1]};
 renderer.render(scene,camera)`,
        );
      }
      await route.fulfill({ response, body });
    });
    const btn = (name) => page.getByRole("button", { name, exact: true });
    await page.goto(
      {
        drive: "/maps/realworld-simulation?driving=offline",
        map: "/map",
        estate: "/maps/real-estate",
        data: "/tools/geodata-engine",
        world: "/maps/gaming-simulation",
        diff: "/tools/mapdiff-ai",
      }[mode],
      { waitUntil: "domcontentloaded" },
    );
    async function probe() {
      console.log((await page.locator("body").innerText()).slice(0, 1500));
      await page.screenshot({ path: CACHE + "/" + mode + ".jpg" });
    }
    if (mode === "drive") {
      await page.waitForSelector("[data-prepared-ready=true]", {
        timeout: 150000,
      });
      if (await btn("Show panel").isVisible()) await btn("Show panel").click();
      await btn("Calculate route").click();
      await btn("Start route").waitFor();
      await page
        .locator("select:has(option[value=lead-stop])")
        .selectOption("lead-stop", { force: true });
      await page
        .getByLabel("Playback speed")
        .selectOption("1", { force: true });
      await page.waitForTimeout(1200);
      await probe();
      console.log(
        await page.evaluate(() => [
          !!window.driver,
          window.driver?.journey?.offsets.at(-1),
          window.driver?.traffic?.duration,
          window.driver?.view.canvas.width,
        ]),
      );
      if (!windowProbe()) await drive();
    } else if (mode === "map") {
      await page.waitForFunction(() => window.city?.isStyleLoaded());
      await page.waitForTimeout(2000);
      await probe();
      if (!windowProbe()) await map();
    } else {
      await page.waitForTimeout(5000);
      await probe();
      if (!windowProbe()) await other();
    }
    function windowProbe() {
      return process.argv.includes("probe");
    }
    async function drive() {
      await btn("Start route").click();
      const route = await page.evaluate(
        ([w, h]) => {
          const d = driver,
            v = d.view;
          cancelAnimationFrame(d.loop);
          d.setLabelsEnabled(false);
          v.size = () => false;
          v.resize.disconnect();
          v.renderer.setPixelRatio(1);
          v.renderer.setSize(w, h, false);
          v.camera.aspect = w / h;
          window.snap = (s, dt, seek) => {
            if (window.corner) {
              if (seek != null) {
                d.seekRoute(seek / d.duration);
                window.locked = d.pose.yaw + window.corner;
              }
            }
            cancelAnimationFrame(d.loop);
            if (seek != null) d.seekRoute(seek / d.duration);
            d.setPlayback(true, 1);
            if (seek != null)
              d.setEnvironment("clear", 17.65, s >= 51 && s < 55);
            const a = Math.max(0, Math.min(1, (s - 18) / 8)),
              u = a * a * (3 - 2 * a);
            let r = 8,
              side = 0,
              height = 3,
              aim = 4,
              up = 1,
              fov = 47;
            d.perspective = "Chase";
            if (s < 26) {
              const phi = 2.85 * (1 - u) + 0.18;
              const dist = 6 + 65 * (1 - a) ** 3;
              r = dist * Math.cos(phi);
              side = dist * Math.sin(phi);
              height = 1.18 + 98 * (1 - a) ** 3;
              aim = 0.15;
              up = 0.79;
              fov = 43;
            } else if (s < 32) {
              const t = (s - 26) / 6;
              r = 5.9 + 3 * t;
              side = 1.07 * (1 - t);
              height = 1.18 + 3 * t;
              aim = 0.15 + 4 * t;
              up = 0.79;
            } else if (s < 37) {
              r = 9;
              side = 0.7;
              height = 3.7;
              aim = 5;
            } else if (s < 45) {
              const t = (s - 37) / 8;
              r = 9 - 2.4 * t;
              side = 1.8 * Math.sin(t * 2.5);
              height = 4.6 - 2.35 * t;
              aim = 5 - t * 3;
            } else if (s < 51 || s >= 78) {
              d.perspective = "Driver view";
              r = -0.76;
              side = -0.18;
              height = 1.32;
              up = 1.18;
              aim = 16;
              fov = 59;
            } else if (s < 55) {
              const t = (s - 51) / 4;
              r = 8 + t * 2;
              side = -t * 3;
              height = 2 + 8 * t * t;
              aim = 3;
            } else if (s < 58) {
              r = 4;
              side = 1;
              height = 20 + (s - 55) * 4;
              aim = 4;
            } else {
              const t = (s - 58) / 6;
              r = 6 + 73 * t;
              side = -32 * t * t;
              height = 12 + 260 * t * t;
              aim = 5 + 12 * t;
            }
            if (window.corner) {
              r = 10.5;
              side = 0.4 * (s - 26);
              height = 8 - (s - 26) * 0.52;
              up = 0.5;
              aim = 0.1;
              fov = 54;
            }
            window.lens = (engine) => {
              const { vehicle, camera } = v,
                p = vehicle.position,
                yaw = window.locked ?? -vehicle.rotation.y,
                si = Math.sin(yaw),
                co = Math.cos(yaw);
              camera.position.set(
                p.x - r * si + side * co,
                p.y + height,
                p.z + r * co + side * si,
              );
              camera.up.set(0, 1, 0);
              camera.lookAt(p.x + aim * si, p.y + up, p.z - aim * co);
              camera.fov = fov;
              camera.updateProjectionMatrix();
            };
            d.animate(d.last + dt * 1000);
            cancelAnimationFrame(d.loop);
            const info = d.traffic.at(d.routeClock),
              pos = d.local.toGeo(d.pose.x, d.pose.z);
            const tags = v.trafficActors
              .map((obj) => {
                const p = v.vehicle.position
                  .clone()
                  .set(obj.x, d.floor(obj.x, obj.z) + 1, obj.z)
                  .project(v.camera);
                return [obj.id, p.x, p.y, p.z];
              })
              .filter(
                ([, x, y, z]) =>
                  Math.abs(x) < 1 && Math.abs(y) < 1 && z > 0 && z < 1,
              );
            return [
              v.canvas.toDataURL("image/jpeg", 0.967).split(",")[1],
              { ...info, pos, clock: d.routeClock, tags },
            ];
          };
          return [
            d.journey,
            d.duration,
            Array.from({ length: Math.ceil(d.duration * 10) }, (_, i) =>
              d.traffic.at(i / 10),
            ).findIndex((f) => f.leadPhase === "Braking") / 10,
          ];
        },
        [W, H],
      );
      write("journey.json", JSON.stringify(route));
      console.log("braking", route[2]);
      const take = Number(process.env.TURN);
      const ranges = take
        ? [[26, 32, take]]
        : [
            [18, 26, 3.5],
            [26, 32, 5.5],
            [32, 45, route[2] - 3.6],
            [45, 51, route[2] + 9],
            [51, 55, 70],
            [55, 58, 82],
            [58, 64, 93],
            [78, 86, route[2] - 3],
          ];
      if (take)
        await page.evaluate(
          (x) => (window.corner = x),
          take === 19 || take === 86 ? -0.67 : 0.67,
        );
      let t0 = Date.now(),
        n = 0;
      for (const [start, end, base] of ranges) {
        if (
          process.env.ONLY &&
          !process.env.ONLY.split(",").includes(String(start))
        )
          continue;
        for (let i = start * 24; i < end * 24; i += draft ? 24 : 1) {
          const s = i / 24,
            seek = draft || i === start * 24 ? base + (s - start) : null;
          const [data, info] = await page.evaluate(
            (opts) => snap(...opts),
            [s, take ? 1 / 48 : s < 26 ? 1 / 96 : 1 / 24, seek],
          );
          if (!draft && i % 24 === 0)
            console.log(
              "canvas",
              await page.evaluate(() => [
                driver.view.canvas.width,
                driver.view.canvas.height,
              ]),
            );
          const name = take
            ? "turn" + take + "-" + i
            : (draft ? "draft" : "frames/d") + i;
          write(name + ".jpg", Buffer.from(data, "base64"));
          write(name + ".json", JSON.stringify(info));
          n++;
          if (i % 48 === 0)
            console.log(
              s,
              info.clock,
              info.leadPhase,
              (n * 1000) / (Date.now() - t0),
            );
        }
      }
    }

    async function map() {
      await page.getByLabel("Basemap", { exact: true }).selectOption("Dark");
      await page.evaluate(
        ([w, h]) => {
          const m = city;
          Object.assign(m.getContainer().style, {
            width: w + "px",
            height: h + "px",
            position: "fixed",
            inset: "0",
          });
          m.resize();
          m.jumpTo({ center: [-83.741, 42.277], zoom: 14.1 });
        },
        [W, H],
      );
      await page.waitForTimeout(2100);
      const list = JSON.parse(fs.readFileSync(CACHE + "/michigan.json"));
      const ts = require(ROOT + "/node_modules/typescript");
      const module = ts.transpileModule(
        fs.readFileSync(
          ROOT +
            "/products/ndc-data-explorer/frontend/src/components/map/beacons.ts",
          "utf8",
        ),
        {
          compilerOptions: {
            target: ts.ScriptTarget.ES2020,
            module: ts.ModuleKind.CommonJS,
          },
        },
      ).outputText;
      await page.addScriptTag({
        content:
          "(()=>{let exports={};" +
          module +
          "; window.beacon=exports.createBeacons})()",
      });
      await page.evaluate((list) => {
        const m = city;
        window.snapMap = async (s) => {
          const t = Math.min(1, Math.max(0, (s - 9) / 10)),
            a = t * t * (3 - 2 * t);
          const e = (s - 86) / 6;
          const opts =
            s < 80
              ? {
                  center: [-83.7385 - 0.00455 * a, 42.277 - 0.00282 * a],
                  pitch: Math.max(0, (a - 0.22) / 0.78) * 62,
                  bearing: -12 + 95 * a,
                  zoom: 14.1 + 3.9 * a,
                }
              : {
                  center: [-83.54 - 0.2 * e, 42.33 - 0.05 * e],
                  pitch: 42 + 15 * e,
                  bearing: -26 + 44 * e,
                  zoom: 8.5 + 1.6 * e,
                };
          m.jumpTo(opts);
          if (!m.areTilesLoaded()) await new Promise((r) => setTimeout(r, 55));
          if (s === 86 || s === 9)
            await new Promise((r) => setTimeout(r, 2500));
          return new Promise((resolve) => {
            m.once("render", () => {
              const c = m.getCanvas(),
                canvas = document.createElement("canvas");
              canvas.width = c.width;
              canvas.height = c.height;
              const ctx = canvas.getContext("2d");
              ctx.drawImage(c, 0, 0);
              if (s >= 86) ctx.drawImage(window.glow, 0, 0);
              resolve(canvas.toDataURL("image/jpeg", 0.97).split(",")[1]);
            });
            m.triggerRepaint();
          });
        };
        window.lights = () => {
          m.setMaxBounds(null);
          m.setMinZoom(4);
          const c = (window.glow = document.createElement("canvas"));
          Object.assign(c.style, {
            width: m.getCanvas().width + "px",
            height: m.getCanvas().height + "px",
            position: "absolute",
            top: 0,
          });
          document.body.append(c);
          const layer = beacon(m, c, {
            fromLngLat: ([lng, lat]) => ({
              x: (lng + 180) / 360,
              y:
                (180 -
                  (180 / Math.PI) *
                    Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) /
                360,
              meterInMercatorCoordinateUnits: () =>
                1 / (40075017 * Math.cos((lat * Math.PI) / 180)),
            }),
          });
          m.addLayer(layer.layer);
          layer.update({
            points: list
              .filter((r) => r.centroid)
              .map((r) => ({
                lng: r.centroid.longitude,
                lat: r.centroid.latitude,
                sector: r.sector,
                mtco2e: r.emissionsQuantity / 1e6,
              })),
            selected: null,
            highlight: null,
          });
        };
      }, list);
      for (const [start, end] of [
        [9, 19],
        [86, 92],
      ]) {
        if (process.env.ONLY && +process.env.ONLY !== start) continue;
        if (start === 86) await page.evaluate(() => lights());
        for (let i = start * 24; i < end * 24; i += draft ? 24 : 1) {
          if (i === 12 * 24) {
            await btn("Switch to 3D")
              .click({ timeout: 2000 })
              .catch(() => {});
            await page.waitForTimeout(900);
            await page.evaluate(() => city.stop());
          }
          const data = await page.evaluate((s) => snapMap(s), i / 24);
          write(
            (draft ? "test" : "frames/m") + i + ".jpg",
            Buffer.from(data, "base64"),
          );
          if (i % 48 === 0) console.log(i);
        }
      }
    }
    async function other() {
      if (mode !== "estate") return;
      await page.locator(".re-open-record").first().click();
      const door = btn("Front door");
      await page.waitForTimeout(3000);
      console.log((await page.locator("body").innerText()).slice(-880));
      if (!(await door.isVisible()))
        await btn("Explore exterior").click({ timeout: 5000 });
      await door.waitFor({ timeout: 12000 });
      await page.waitForFunction(() => !!window.tour, null, { timeout: 6000 });
      for (let i = 99 * 24; i < 106 * 24; i += draft ? 24 : 1) {
        if (i === 102 * 24) {
          await door.click();
          await page.waitForTimeout(500);
        }
        if (i === 103 * 24) {
          await btn("Enter building").click();
          await page.waitForTimeout(1000);
        }
        const data = await page.evaluate(
          ([s, w, h]) => tour(s, w, h),
          [i / 24, W, H],
        );
        write(
          (draft ? "test" : "frames/e") + i + ".jpg",
          Buffer.from(data, "base64"),
        );
      }
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
