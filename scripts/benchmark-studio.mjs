import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

import { chromium, request } from "@playwright/test";
const origin = process.env.PLATFORM_PROBE_ORIGIN ?? "http://127.0.0.1:3222";
if (!["127.0.0.1", "localhost"].includes(new URL(origin).hostname)) {
  throw new Error("The performance probe requires a loopback deployment.");
}
const quantile = (values, p) => {
  const ordered = [...values].sort((a, b) => a - b);
  return +ordered[Math.ceil(p * ordered.length) - 1].toFixed(2);
};
function summarize(values) {
  return {
    count: values.length,
    p50: quantile(values, 0.5),
    p95: quantile(values, 0.95),
    p99: quantile(values, 0.99),
  };
}
async function signIn(api) {
  const result = await api.post("/api/login", {
    headers: { origin, accept: "application/json" },
    form: {
      username: process.env.SHERPAI_GATE_USER,
      password: process.env.SHERPAI_GATE_PASSWORD,
    },
  });
  if (!result.ok())
    throw new Error(`Probe login failed with status ${result.status()}`);
}

if (process.argv[2] === "api") {
  const api = await request.newContext({ baseURL: origin });
  try {
    await signIn(api);
    const paths = {
      catalog: ["/api/map/city"],
      search: ["/api/map/city?q=library"],
      tile: ["/api/map/city/tiles/16/17522/24259"],
      scene500: [
        "/api/realworld/world?center=-83.7447,42.2749&radius=500&offline=1",
      ],
      scene2000: [
        "/api/realworld/world?center=-83.7447,42.2749&radius=2000&offline=1",
      ],
      sceneAdjacent: Array.from(
        { length: 12 },
        (_, index) =>
          `/api/realworld/world?center=${(-83.7495 + index * 0.0008).toFixed(5)},42.2753&radius=500&offline=1`,
      ),
    };
    for (const [name, endpoints] of Object.entries(paths)) {
      const readings = [];
      const hash = createHash("sha256");
      const repetitions = endpoints.length > 1 ? endpoints.length : 24;
      let bytes = 0;
      for (let i = -1; i < repetitions; i++) {
        const start = performance.now();
        const res = await api.get(endpoints[Math.max(0, i) % endpoints.length]);
        const body = await res.body();
        if (!res.ok()) throw new Error(`${name} returned ${res.status()}`);
        const elapsed = performance.now() - start;
        await res.dispose();
        if (i < 0) continue;
        readings.push(elapsed);
        hash.update(body);
        bytes += body.byteLength;
      }
      console.log(
        JSON.stringify({
          name,
          ...summarize(readings),
          bytes,
          digest: hash.digest("hex"),
        }),
      );
    }
  } finally {
    await api.dispose();
  }
} else {
  const browser = await chromium.launch({
    headless: true,
    args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
  });
  try {
    if (process.argv[2] === "pages") {
      const api = await request.newContext({ baseURL: origin });
      await signIn(api);
      const session = await api.storageState();
      await api.dispose();
      for (const route of ["/", "/login", "/work", "/capabilities"]) {
        const readings = [];
        for (let i = 0; i < 7; i++) {
          const context = await browser.newContext({
            baseURL: origin,
            viewport: { width: 1280, height: 900 },
            storageState: route === "/login" ? undefined : session,
          });
          const page = await context.newPage();
          await page.addInitScript(() => {
            window.probe = { lcp: 0, cls: 0 };
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries())
                window.probe.lcp = entry.startTime;
            }).observe({ type: "largest-contentful-paint", buffered: true });
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries())
                if (!entry.hadRecentInput) window.probe.cls += entry.value;
            }).observe({ type: "layout-shift", buffered: true });
          });
          await page.goto(route, { waitUntil: "load" });
          if (new URL(page.url()).pathname !== route)
            throw new Error(`Probe was redirected from ${route}`);
          await page.waitForTimeout(700);
          readings.push(
            await page.evaluate(() => ({
              ...window.probe,
              js: performance
                .getEntriesByType("resource")
                .filter(
                  (entry) =>
                    entry.initiatorType === "script" ||
                    /\.js$/.test(entry.name),
                )
                .reduce((sum, entry) => sum + entry.encodedBodySize, 0),
            })),
          );
          await context.close();
        }
        console.log(
          JSON.stringify({
            route,
            lcp: summarize(readings.map((v) => v.lcp)),
            maxCls: Math.max(...readings.map((v) => v.cls)),
            js: [...new Set(readings.map((v) => v.js))],
          }),
        );
      }
    } else {
      const context = await browser.newContext({
        baseURL: origin,
        viewport: { width: 1280, height: 900 },
      });
      await signIn(context.request);
      const length = +(process.env.PLATFORM_SOAK_MINUTES ?? "60") * 60_000;
      let errors = 0;
      let attempts = 0;
      const page = await context.newPage();
      page.on("pageerror", (err) => {
        errors++;
        console.error(err.message);
      });
      page.on("console", (msg) => {
        if (
          /CONTEXT_LOST|GL_INVALID|THREE\.WebGLProgram|Out of memory/i.test(
            msg.text(),
          )
        ) {
          errors++;
          console.error(msg.text());
        }
      });
      const cdp = await context.newCDPSession(page);
      const start = performance.now();
      do {
        const cycle = performance.now();
        await page.goto("/maps/realworld-simulation?driving=offline", {
          waitUntil: "domcontentloaded",
        });
        await page
          .locator(
            '[data-prepared-ready="true"][data-render-profile="Reality+"]',
          )
          .waitFor({ timeout: 120_000 });
        const calculate = page.getByRole("button", {
          name: "Calculate route",
          exact: true,
        });
        if (!(await calculate.isVisible()))
          await page
            .getByRole("button", { name: "Show panel", exact: true })
            .click();
        await calculate.click();
        await page.getByLabel("Playback speed").selectOption("4");
        await page
          .getByRole("button", { name: "Start route", exact: true })
          .click();
        const frames = await page.evaluate(async () => {
          const frames = [];
          let previous = performance.now();
          const start = previous;
          while (previous - start < 20_000) {
            const now = await new Promise((resolve) =>
              requestAnimationFrame(resolve),
            );
            frames.push(now - previous);
            previous = now;
          }
          return frames.slice(1);
        });
        const slowest = frames
          .toSorted((a, b) => b - a)
          .slice(0, Math.ceil(frames.length / 100));
        const lowFps =
          (1000 * slowest.length) /
          slowest.reduce((sum, frame) => sum + frame, 0);
        await page.goto("/settings", { waitUntil: "load" });
        await cdp.send("HeapProfiler.collectGarbage");
        const { usedSize: retainedHeap } = await cdp.send(
          "Runtime.getHeapUsage",
        );
        const elapsed = performance.now() - start;
        console.log(
          JSON.stringify({
            attempts: ++attempts,
            minutes: +(elapsed / 60_000).toFixed(2),
            retainedHeap,
            frames: summarize(frames),
            fps: +(
              (1000 * frames.length) /
              frames.reduce((sum, frame) => sum + frame, 0)
            ).toFixed(2),
            lowFps: +lowFps.toFixed(2),
            errors,
          }),
        );
        await page.waitForTimeout(
          Math.max(0, 60_000 - (performance.now() - cycle)),
        );
      } while (performance.now() - start < length);
      if (errors) process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}
