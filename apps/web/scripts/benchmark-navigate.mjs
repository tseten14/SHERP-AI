import { chromium } from "@playwright/test";

const [phase, port = "3039", speedArgument = "1"] = process.argv.slice(2);
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
const slow = speedArgument === "slow";
const speed = slow ? 1 : Number(speedArgument);

try {
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.addEventListener("map-drive-benchmark", (event) => {
      window.driveBenchmark = event.detail;
    });
  });
  let delayedTiles = 0;
  if (slow) {
    await page.route(
      /\/api\/map\/city\/tiles\/|tiles\.openfreemap\.org\/.*\/\d+\/\d+\/\d+/,
      async (request) => {
        delayedTiles++;
        await new Promise((resolve) => setTimeout(resolve, 450));
        await request.continue().catch(() => {});
      },
    );
  }
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(`http://127.0.0.1:${port}/map`);
  await button("Navigate").click();
  await page.getByRole("button", { name: /^From/ }).click();
  await page.getByLabel("Coordinates").fill("42.2777, -83.7493");
  await button("Set origin").click();
  await page.getByRole("button", { name: /^To / }).click();
  await page.getByLabel("Coordinates").fill("42.2717, -83.7437");
  await button("Set destination").click();
  const response = page.waitForResponse((r) =>
    r.url().includes("/api/map/route?"),
  );
  await button("Calculate route").click();
  const { routes } = await (await response).json();
  const route = routes?.[0];
  const turn = route?.turns.find((t) =>
    /left onto Hill Street/i.test(t.instruction),
  );
  if (!turn) throw new Error("Valhalla did not return the intended left turn");
  const junction = route.offsets[turn.begin_shape_index];
  const total = route.offsets.at(-1);
  await button("Start 3D Navigation").click();
  await button("Pause").click();
  await page
    .getByRole("slider", { name: /Route progress/ })
    .fill(String(Math.round(((junction - 166) / total) * 1000)));
  await page
    .getByRole("combobox", { name: "Speed" })
    .selectOption(String(speed));
  await page.waitForFunction(() =>
    window.driveBenchmark?.map.getLayer("navigation-car"),
  );
  await button("Resume").click();
  await button("Hide panel").click();

  const result = await page.evaluate(
    ({ junction, speed }) =>
      new Promise((resolve) => {
        const { map, pose } = window.driveBenchmark;
        const frameTimes = [];
        let last = performance.now(),
          bearing = map.getBearing(),
          maxBearing = 0;
        let previousBuildings,
          buildingDrops = 0,
          visibleCar = 0,
          frames = 0;
        let firstGuide = null,
          exitRoadVisible = false;
        const from = performance.now();
        function tick(now) {
          const elapsed = now - last;
          last = now;
          frameTimes.push(elapsed);
          const change = Math.abs(
            ((map.getBearing() - bearing + 540) % 360) - 180,
          );
          maxBearing = Math.max(maxBearing, change);
          bearing = map.getBearing();
          const { at, d: along } = pose();
          const projected = map.project(at);
          const canvas = map.getCanvas();
          frames++;
          if (
            projected.x >= 0 &&
            projected.y >= 0 &&
            projected.x < canvas.clientWidth &&
            projected.y < canvas.clientHeight &&
            map.getLayer("navigation-car")
          )
            visibleCar++;
          const buildings = map.queryRenderedFeatures({
            layers: ["buildings", "city-buildings"],
          }).length;
          if (previousBuildings > 20 && buildings < previousBuildings * 0.55)
            buildingDrops++;
          previousBuildings = buildings;
          const guide =
            map.getLayer("turn-street") &&
            map
              .queryRenderedFeatures({ layers: ["turn-street"] })
              .some((feature) => feature.properties.street === "Hill Street");
          const arrow =
            map.getLayer("turn-arrow") &&
            map.queryRenderedFeatures({ layers: ["turn-arrow"] }).length > 0 &&
            map.queryRenderedFeatures({ layers: ["turn-tip"] }).length > 0;
          if (guide && arrow && firstGuide === null)
            firstGuide = Math.round(junction - along);
          if (along >= junction + 4) {
            exitRoadVisible ||= Boolean(
              guide ||
              map
                .queryRenderedFeatures({ layers: ["names"] })
                .some((feature) => feature.properties.name === "Hill Street"),
            );
          }
          if (along >= junction + 18 || now - from >= 45000 / speed) {
            frameTimes.sort((a, b) => a - b);
            resolve({
              frames,
              p95: Number(
                frameTimes[Math.floor(frameTimes.length * 0.95)].toFixed(2),
              ),
              maxBearing: Number(maxBearing.toFixed(2)),
              visibleCar,
              buildingDrops,
              firstGuide,
              exitRoadVisible,
              crossed: along >= junction + 4,
            });
          } else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
    { junction, speed },
  );
  console.log(
    JSON.stringify({
      phase,
      speed,
      slow,
      delayedTiles,
      ...result,
      errors,
      pass:
        errors.length === 0 &&
        result.firstGuide >= 100 &&
        result.frames === result.visibleCar &&
        result.buildingDrops === 0 &&
        result.maxBearing <= 4 &&
        result.exitRoadVisible &&
        result.crossed &&
        (!slow || delayedTiles > 0),
    }),
  );
  if (process.env.MAP_BENCHMARK_CAPTURE) {
    await button("Show panel").click();
    await button("Pause").click();
    await page
      .getByRole("slider", { name: /Route progress/ })
      .fill(String(Math.round(((junction - 105) / total) * 1000)));
    await button("Hide panel").click();
    await page.waitForTimeout(900);
    await page.screenshot({ path: process.env.MAP_BENCHMARK_CAPTURE });
  }
} finally {
  await browser.close();
}
