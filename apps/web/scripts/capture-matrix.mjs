import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const origin = process.env.REVIEW_URL ?? "http://127.0.0.1:3001";
const output = resolve(
  import.meta.dirname,
  "../../..",
  ".review",
  process.argv[2] ?? "after",
);
const routes = {
  home: "/",
  work: "/work",
  footprints: "/work/molokai-footprints",
  platform: "/platform",
  contact: "/contact",
};
const profiles = {
  desktop: { viewport: { width: 1440, height: 1000 } },
  mobile: {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
};

await mkdir(output, { recursive: true });
const browser = await chromium.launch(
  process.env.CI ? {} : { channel: "chrome" },
);
try {
  for (const [profile, options] of Object.entries(profiles)) {
    const page = await browser.newPage({ ...options, reducedMotion: "reduce" });
    for (const [name, route] of Object.entries(routes)) {
      const response = await page.goto(origin + route, {
        waitUntil: "networkidle",
      });
      if (!response?.ok())
        throw new Error(`Capture failed for ${route}: ${response?.status()}`);
      await page.screenshot({
        path: resolve(output, `${name}-${profile}.png`),
        fullPage: true,
        animations: "disabled",
      });
    }
    await page.close();
  }

  const samples = [];
  for (let run = 0; run < 3; run++) {
    const page = await browser.newPage(profiles.mobile);
    const session = await page.context().newCDPSession(page);
    await session.send("Network.enable");
    await session.send("Network.setCacheDisabled", { cacheDisabled: true });
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 200_000,
      uploadThroughput: 93_750,
    });
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.addInitScript(() => {
      window.reviewVitals = { lcp: null, lcpElement: "", cls: 0 };
      new PerformanceObserver((list) => {
        const last = list.getEntries().at(-1);
        if (!last) return;
        window.reviewVitals.lcp = Math.round(last.startTime);
        window.reviewVitals.lcpElement = last.element?.tagName ?? "";
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const shift of list.getEntries())
          if (!shift.hadRecentInput) window.reviewVitals.cls += shift.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(origin, { waitUntil: "networkidle" });
    const result = await page.evaluate(() => {
      const resources = performance.getEntriesByType("resource");
      return {
        ...window.reviewVitals,
        jsBytes: resources
          .filter((entry) => entry.name.endsWith(".js"))
          .reduce((total, entry) => total + entry.transferSize, 0),
        slowest: resources
          .sort((a, b) => b.duration - a.duration)
          .slice(0, 3)
          .map((entry) => ({
            path: new URL(entry.name).pathname,
            ms: Math.round(entry.duration),
            bytes: entry.transferSize,
          })),
      };
    });
    samples.push(result);
    await page.close();
  }
  await writeFile(
    resolve(output, "mobile-performance.json"),
    JSON.stringify(
      {
        profile:
          "390×844; 4× CPU slowdown; 1.6 Mbps down, 0.75 Mbps up, 150 ms latency; empty cache; local Chrome",
        samples,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
