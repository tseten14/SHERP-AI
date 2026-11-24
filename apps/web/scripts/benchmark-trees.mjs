import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const [phase, port = "3041", output = "docs/map/screenshots/trees"] =
  process.argv.slice(2);
if (!["before", "after"].includes(phase))
  throw new Error("Pass before or after as the first argument");
await mkdir(output, { recursive: true });
(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    for (const scale of [1, 2]) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: scale,
      });
      page.on("pageerror", (e) => console.log("ERROR", e.message));
      await page.goto("http://127.0.0.1:" + port + "/map");
      const button = (n) => page.getByRole("button", { name: n, exact: true });
      const search = page.getByRole("textbox", { name: "Find a place" });
      await search.fill("New York Pizza Depot");
      await button("New York Pizza Depot").click();
      await page.waitForTimeout(750);
      await button("Game Mode").click();
      await page.waitForFunction(() =>
        document
          .querySelector(".game-panel strong")
          ?.textContent.includes("mph"),
      );
      await button("Scanner off").click();
      await page.waitForTimeout(1200);
      console.log(
        phase,
        scale,
        await page.locator(".game-panel strong").innerText(),
      );
      if (scale === 1)
        await page.screenshot({ path: output + "/" + phase + ".png" });
      await page.keyboard.down("ArrowUp");
      const stats = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const frames = [];
            let first, last;
            function tick(t) {
              first ??= t;
              if (last !== undefined) frames.push(t - last);
              last = t;
              if (t - first < 8000) requestAnimationFrame(tick);
              else {
                const ordered = frames.toSorted((a, b) => a - b);
                const p = (q) =>
                  +ordered[Math.floor(q * (ordered.length - 1))].toFixed(1);
                resolve({
                  frames: frames.length,
                  median: p(0.5),
                  p95: p(0.95),
                  p99: p(0.99),
                  stalls: frames.filter((v) => v > 100).length,
                });
              }
            }
            requestAnimationFrame(tick);
          }),
      );
      await page.keyboard.up("ArrowUp");
      console.log(
        JSON.stringify({
          phase,
          scale,
          chrome: browser.version(),
          ...stats,
          road: await page.locator(".game-panel strong").innerText(),
        }),
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
