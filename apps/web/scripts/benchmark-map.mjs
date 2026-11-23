import { chromium } from "@playwright/test";

const [phase = "after", port = "3000"] = process.argv.slice(2);
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const width of [1440, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 960 },
      isMobile: width === 390,
      hasTouch: width === 390,
    });
    await p.addInitScript(() => {
      window.blocks = 0;
      new PerformanceObserver((list) =>
        list
          .getEntries()
          .forEach((e) => (window.blocks += Math.max(0, e.duration - 50))),
      ).observe({ type: "longtask", buffered: true });
    });
    const btn = (t) => p.getByRole("button", { name: t, exact: true });
    await p.goto("http://127.0.0.1:" + port + "/map");
    await btn(phase === "before" ? "Route" : "Navigate").click();
    await btn("Calculate route").waitFor();
    await p.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent === "Calculate route" && !b.disabled,
      ),
    );
    const init = await p.evaluate(() => ({
      ready: Math.round(performance.now()),
      js: Math.round(
        performance
          .getEntriesByType("resource")
          .filter(
            (r) =>
              r.name.includes("/_next/") &&
              r.name.split("?")[0].endsWith(".js"),
          )
          .reduce((s, r) => s + r.encodedBodySize, 0) / 1024,
      ),
      blocking: Math.round(window.blocks),
    }));
    const t = Date.now();
    await btn("Calculate route").click();
    const start = btn(
      phase === "before" ? "Start Simulation" : "Start 3D Navigation",
    );
    await start.waitFor();
    const latency = Date.now() - t;
    await start.click();
    const playback = await p.evaluate(
      () =>
        new Promise((resolve) => {
          let frames = 0;
          const start = performance.now(),
            heap = performance.memory.usedJSHeapSize;
          function step(t) {
            frames++;
            if (t - start < 8000) requestAnimationFrame(step);
            else
              resolve({
                fps: Math.round((frames * 1000) / (t - start)),
                heapDeltaMB: Math.round(
                  (performance.memory.usedJSHeapSize - heap) / 1048576,
                ),
                routeCalls: performance
                  .getEntriesByType("resource")
                  .filter((r) => r.name.includes("/api/map/route?")).length,
              });
          }
          requestAnimationFrame(step);
        }),
    );
    await btn("Pause").click();
    console.log(
      JSON.stringify({ phase, width, ...init, latency, ...playback }),
    );
    await p.close();
  }
} finally {
  await browser.close();
}
