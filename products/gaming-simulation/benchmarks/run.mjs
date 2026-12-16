import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const files = new Map([
  ["/scene.js", "benchmarks/scene.mjs"],
  ["/three.module.js", "node_modules/three/build/three.module.js"],
  ["/three.core.js", "node_modules/three/build/three.core.js"],
  ["/noise.js", "node_modules/fastnoise-lite/FastNoiseLite.js"],
]);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://benchmark.test") return route.abort();
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<style>body{margin:0}</style>",
      });
    const path = files.get(url.pathname);
    return path
      ? route.fulfill({ path, contentType: "text/javascript" })
      : route.abort();
  });
  await page.goto("https://benchmark.test/");
  const result = await page.evaluate(async () =>
    (await import("/scene.js")).measure(),
  );
  if (result.triangles < 100 || !Number.isFinite(result.p95Ms))
    throw Error("Incomplete render");
  await mkdir("generated", { recursive: true });
  await page.screenshot({ path: "generated/block.png" });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
