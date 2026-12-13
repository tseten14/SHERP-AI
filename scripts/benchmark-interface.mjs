import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
const require = createRequire(import.meta.url);
const { chromium, webkit, firefox } = require("playwright");
const [dir, mode = "desktop", ...paths] = process.argv.slice(2);
// The local gate credentials must never be sent to a remote benchmark target.
const target = new URL(
  process.env.PLATFORM_PROBE_ORIGIN ?? "http://127.0.0.1:3281",
);
if (
  target.protocol !== "http:" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)
)
  throw Error("Use an HTTP loopback server");
const baseURL = target.origin;
if (
  !dir ||
  !["mobile", "desktop", "tablet", "dark", "firefox", "webkit"].includes(mode)
)
  throw Error("Specify a new output directory and a viewport or engine");
await mkdir(dir, { mode: 0o700 });
const engine = { webkit, firefox }[mode] || chromium;
const browser = await engine.launch({
  headless: true,
  ...(engine === chromium
    ? {
        args: [
          "--enable-gpu",
          "--use-gl=angle",
          "--use-angle=metal",
          "--enable-precise-memory-info",
        ],
      }
    : {}),
});
const viewport =
  mode === "mobile"
    ? { width: 390, height: 844 }
    : mode === "tablet"
      ? { width: 820, height: 1024 }
      : { width: 1440, height: 900 };
const routes = Object.keys(
  require("../apps/web/.next/prerender-manifest.json").routes,
).filter(
  (s) => !s.includes("opengraph") && !s.startsWith("/_") && !s.includes("."),
);
const all = [
  "/login",
  "/signup",
  ...routes,
  "/settings",
  "/tools/geodata-engine",
  "/tools/mapdiff-ai",
  ...[
    "a2-footprints",
    "cv-scan-satellite",
    "thermalpredict-ai",
    "traffic-geoai",
    "ndc-data-explorer",
    "autonomy-roadmate",
  ].map((a) => "/tools/" + a),
  "/missing-route",
];
const metrics = [];
try {
  for (const path of paths.length ? paths : all) {
    if (!/^\/[a-zA-Z0-9_/-]*$/.test(path) || path.includes("//"))
      throw Error("Expected a local route");
    const guest = ["/login", "/signup"].includes(path);
    const c = await browser.newContext({
      baseURL,
      viewport,
      reducedMotion: mode === "mobile" ? "reduce" : "no-preference",
    });
    if (!guest) {
      const r = await c.request.post("/api/login", {
        maxRedirects: 0,
        headers: { origin: baseURL, accept: "application/json" },
        form: {
          username: process.env.SHERPAI_GATE_USER,
          password: process.env.SHERPAI_GATE_PASSWORD,
        },
      });
      if (!r.ok()) throw Error("login " + r.status());
    }
    const p = await c.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.name));
    await p.addInitScript(
      (dark) => {
        if (dark) localStorage.setItem("theme", "dark");
        window.report = { cls: 0, lcp: null, longTasks: 0 };
        for (const type of [
          "largest-contentful-paint",
          "layout-shift",
          "longtask",
        ]) {
          if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
              if (type === "largest-contentful-paint")
                window.report.lcp = Math.round(e.startTime);
              if (type === "layout-shift" && !e.hadRecentInput)
                window.report.cls += e.value;
              if (type === "longtask") window.report.longTasks++;
            }
          }).observe({ type, buffered: true });
        }
      },
      mode === "mobile" || mode === "dark",
    );
    try {
      const res = await p.goto(
        path + (path.includes("realworld") ? "?driving=offline" : ""),
        { waitUntil: "domcontentloaded", timeout: 25000 },
      );
      if (path.includes("realworld"))
        await p
          .locator("[data-prepared-ready=true]")
          .waitFor({ timeout: 24000 })
          .catch(() => errors.push("scene timeout"));
      await p.waitForTimeout(
        path.startsWith("/map") || path.startsWith("/tools") ? 2200 : 750,
      );
      const row = await p.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0],
          entries = performance.getEntriesByType("resource");
        return {
          ...window.report,
          code: location.pathname,
          ttfb: Math.round(nav.responseStart),
          load: Math.round(nav.loadEventEnd),
          scriptsKiB: Math.round(
            entries
              .filter((e) => e.name.split("?")[0].endsWith(".js"))
              .reduce((a, e) => a + e.encodedBodySize, 0) / 1024,
          ),
          requests: entries.length,
          heap: Math.round(performance.memory?.usedJSHeapSize / 1048576),
          overflow: document.documentElement.scrollWidth - innerWidth,
          canvases: document.querySelectorAll("canvas").length,
        };
      });
      const id = path.slice(1).replaceAll("/", "-") || "home";
      await p.screenshot({
        path: dir + "/" + id + ".jpg",
        mask: [p.locator(".settings-dl dd")],
        quality: 83,
        timeout: 12000,
      });
      console.log(path, res.status(), row.lcp, row.overflow, errors);
      metrics.push({ path, status: res.status(), ...row, errors });
    } catch (e) {
      console.error(path, e.message.slice(0, 125));
      metrics.push({ path, error: e.name });
    }
    await c.close();
    await writeFile(dir + "/audit.json", JSON.stringify(metrics, null, 2));
  }
} finally {
  await browser.close();
}
if (
  metrics.some(
    (row) =>
      row.error ||
      row.errors.length ||
      row.overflow > 0 ||
      row.status !== (row.path === "/missing-route" ? 404 : 200),
  )
)
  process.exitCode = 1;
