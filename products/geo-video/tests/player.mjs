import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    colorScheme: "light",
    viewport: { width: 1240, height: 895 },
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await page.goto("http://127.0.0.1:8186/");
  await page.screenshot({ path: "/tmp/geov-home.png" });
  await page.click("#theme");
  await page.reload();
  assert(await page.locator("html.dark").count());
  await page.click("#theme");
  await page.locator("#privacySummary").click();
  await page.uncheck("#faces");
  assert.equal(
    await page.innerText("#blurStatus"),
    "Blur lower vehicle regions",
  );
  await page.check("#faces");
  await page.locator("#privacySummary").click();
  await page.setViewportSize({ width: 390, height: 820 });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.screenshot({ path: "/tmp/geov-mobile.png" });
  await page.setViewportSize({ width: 1240, height: 895 });
  await page.locator("#file").setInputFiles(process.argv[2]);
  await page.click("#run", { timeout: 12000 });
  await page.locator("#results").waitFor({ timeout: 45000 });
  await page.waitForFunction(
    () => document.querySelector("#video").readyState >= 2,
  );
  await page.waitForFunction(() =>
    document.querySelector("#count").textContent.startsWith("Frame 1 "),
  );
  await page.setViewportSize({ width: 1440, height: 720 });
  assert(
    await page.evaluate(
      () =>
        document.querySelector("#viewer").clientWidth ===
        document.querySelector("#stage").clientWidth,
    ),
  );
  await page.setViewportSize({ width: 1240, height: 895 });
  await page.click("#next");
  await page.waitForFunction(() =>
    document.querySelector("#count").textContent.startsWith("Frame 2 "),
  );
  await page.click("#prev");
  await page.waitForFunction(() =>
    document.querySelector("#count").textContent.startsWith("Frame 1 "),
  );
  await page.locator("#video").evaluate((v) => {
    v.currentTime = 1.17;
  });
  await page.waitForFunction(() =>
    document.querySelector("#count").textContent.startsWith("Frame 12 "),
  );
  await page.screenshot({ path: "/tmp/geov-review.png", fullPage: true });
  await page.locator("#video").evaluate((v) => v.play());
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 1.6,
  );
  await page.locator("#video").evaluate((v) => v.pause());
  await page.click("#original");
  await page.click("#review");
  await page.uncheck("#boxes");
  await page.check("#boxes");
  assert.equal(await page.locator("#error").textContent(), "");
  assert.deepEqual(errors, []);
  page.once("dialog", (dialog) => dialog.accept());
  await page.click("#remove");
  await page.locator("#browse").waitFor();
  console.log("Playback checks passed");
} finally {
  await browser.close();
}
