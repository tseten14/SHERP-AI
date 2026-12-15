import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("http://127.0.0.1:8186/");
  await page.waitForFunction(
    () => !document.querySelector("#model").options[1].disabled,
  );
  await page.selectOption("#model", "geovision");
  await page.locator("#file").setInputFiles(process.argv[2]);
  await page
    .locator("#telemetry")
    .setInputFiles({
      name: "track.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("t,lat,lon,speed_mps\n0,42,-83,8\n1,42.00008,-83,9"),
    });
  assert(!(await page.isChecked("#plates")));
  assert(await page.isChecked("#vehicles"));
  await page.check("#location");
  await page
    .locator("details.setup")
    .first()
    .evaluate((e) => (e.open = true));
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1300, height: 1000 });
  await page.click("#run");
  await page.locator("#results").waitFor();
  await page.selectOption("#mapLayer", "closeness_png");
  await page.waitForFunction(() =>
    document.getElementById("legend").textContent.includes("relative"),
  );
  await page.selectOption("#mapLayer", "semantic_png");
  await page.waitForFunction(() =>
    document.getElementById("legend").textContent.includes("vegetation"),
  );
  await page.waitForFunction(() => {
    const layer = document.getElementById("raster");
    const overlay = document.getElementById("overlay");
    return layer.width === overlay.width && layer.height === overlay.height;
  });
  await page.click("#next");
  await page.waitForFunction(() =>
    document.getElementById("count").textContent.includes("Frame 2 "),
  );
  assert.match(await page.locator("#sensors").innerText(), /Camera/);
  await page.screenshot({ path: "/tmp/g2-review.png", fullPage: true });
  for (const link of ["eventFile", "siteFile"]) {
    const url = await page.getAttribute("#" + link, "href");
    const res = await page.request.get(new URL(url, page.url()).toString());
    assert(res.ok());
    const body = await res.json();
    if (link === "siteFile")
      assert.equal(body.features[0].properties.role, "recording vehicle");
  }
  assert.deepEqual(errors, []);
  page.once("dialog", (d) => d.accept());
  await page.click("#remove");
  await page.locator("#browse").waitFor();
  console.log(
    "GeoVision, map layers, sidecars, coordinate consent, downloads and deletion passed",
  );
} finally {
  await browser.close();
}
