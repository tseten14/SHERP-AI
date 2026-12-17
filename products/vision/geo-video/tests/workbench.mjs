import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

const samples = process.argv[2],
  out = process.argv[3];
if (!samples || !out)
  throw Error("Supply fixture folder and private output folder");
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  colorScheme: "dark",
  viewport: { width: 1380, height: 1000 },
});
const errors = [],
  remote = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(90000);
const local = process.env.GEOVIDEO_TEST_ORIGIN || "http://127.0.0.1:8186";
const metrics = {};
await page.route("**/*", (route) => {
  const origin = new URL(route.request().url()).origin;
  if (origin === local) return route.continue();
  remote.push(origin);
  return route.abort();
});
const snap = async (name) =>
  page.screenshot({ path: path.join(out, name + ".png"), fullPage: true });
const upload = async (name) => {
  await page.locator("#file").setInputFiles(path.join(samples, name + ".mp4"));
  await page.waitForFunction(() => !document.querySelector("#run").disabled);
};
const run = async () => {
  await page.click("#run");
  await page.locator("#progress").waitFor();
  await page.waitForFunction(
    () =>
      !document.querySelector("#results").hidden ||
      document.querySelector("#error").textContent,
  );
  assert.equal(await page.innerText("#error"), "");
  await page.waitForFunction(
    () =>
      document.querySelector("#video").readyState >= 2 &&
      document.querySelector("#count").innerText.startsWith("Frame"),
  );
};
const remove = async () => {
  page.once("dialog", (d) => d.accept());
  await page.click("#remove");
  await page.locator("#browse").waitFor();
};
const tab = async (name) => page.click('[data-tab="' + name + '"]');
const checkWidth = async () =>
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
try {
  await page.goto(local);
  await page.waitForFunction(
    () => !document.querySelector("#model").options[1].disabled,
  );
  assert.deepEqual(
    await page
      .locator("#model option:enabled")
      .evaluateAll((items) =>
        items.map((item) => item.value).filter((value) => value !== "sam3.1"),
      ),
    ["open-source", "geovision", "yolo", "sam3"],
  );
  await snap("setup");
  await page.setViewportSize({ width: 390, height: 844 });
  await checkWidth();
  assert(
    await page.evaluate(
      () =>
        document.querySelector("#browse").getBoundingClientRect().right <=
        innerWidth,
    ),
  );
  await snap("mobile");
  await page.setViewportSize({ width: 1380, height: 1000 });
  await page.getByRole("button", { name: "Browse samples" }).click();
  const catalog = page.getByRole("dialog", { name: "Dashcam samples" });
  await catalog.getByRole("button", { name: /Kranj dashcam sample/ }).click();
  await page.getByRole("heading", { name: "Kranj dashcam sample" }).waitFor();
  await page.locator("#sampleCredit").waitFor();
  await page.click("#run");
  await page.locator("#progress").waitFor();
  await page.click("#cancel");
  await page.waitForFunction(() =>
    document.querySelector("#error").innerText.includes("cancelled"),
  );
  const originalSource = await page.locator("#video").evaluate((v) => v.src);
  await run();
  assert(originalSource.startsWith("blob:"));
  assert.equal(
    await page.locator("#video").evaluate((v) => v.currentSrc),
    originalSource,
  );
  const frameHash = () =>
    page.locator("#video").evaluate(async (video) => {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      return [...new Uint8Array(await crypto.subtle.digest("SHA-256", pixels))];
    });
  const analyzedPixels = await frameHash();
  await page.click("#original");
  assert.deepEqual(await frameHash(), analyzedPixels);
  await page.click("#review");
  assert.deepEqual(await frameHash(), analyzedPixels);
  assert.equal(await page.isChecked("#area"), false);
  await page.check("#previewBlur");
  await page.waitForFunction(() =>
    document.querySelector("#video").currentSrc.endsWith("/files/review.mp4"),
  );
  await page.uncheck("#previewBlur");
  await page.waitForFunction(
    (url) => document.querySelector("#video").currentSrc === url,
    originalSource,
  );
  await tab("route");
  assert.match(await page.innerText("#mapNote"), /GPS log/);
  await tab("inspect");
  await page.selectOption("#rate", "1.5×");
  const playbackStart = await page.evaluate(() => [
    performance.now(),
    document.querySelector("#video").getVideoPlaybackQuality().totalVideoFrames,
  ]);
  await page.click("#play");
  await page.waitForFunction(
    () => document.querySelector("#video").currentTime > 1,
  );
  await page.click("#play");
  metrics.playback = await page.evaluate(([start, frames]) => {
    const el = document.querySelector("#video"),
      q = el.getVideoPlaybackQuality();
    return {
      total: q.totalVideoFrames,
      playbackFps:
        ((q.totalVideoFrames - frames - q.droppedVideoFrames) * 1000) /
        (performance.now() - start),
      dropped: q.droppedVideoFrames,
      seconds: el.currentTime,
      rate: el.playbackRate,
    };
  }, playbackStart);
  await page.selectOption("#rate", "1×");
  await page.selectOption("#zoom", "2");
  await page.locator("#timeline").click({ position: { x: 210, y: 34 } });
  metrics.seek = await page.evaluate(async () => {
    const el = document.querySelector("#video");
    const times = [];
    for (const t of [1.2, 4.2, 2.3, 0.8]) {
      const start = performance.now();
      await new Promise((r) => {
        el.addEventListener("seeked", r, { once: true });
        el.currentTime = t;
      });
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      times.push({
        ms: performance.now() - start,
        canvasAndLabelsMs: lastDrawMs,
      });
    }
    return times;
  });
  await page.selectOption("#zoom", "1");
  await page.locator("#objects button").first().click();
  assert.match(await page.innerText("#track"), /this run/);
  await page.click("#full");
  await page.waitForFunction(() => !!document.fullscreenElement);
  await page.click("#full");
  await page.waitForFunction(() => !document.fullscreenElement);
  await snap("inspection");
  await page.click("#split");
  await page.waitForFunction(
    () => document.querySelector("#peer").readyState >= 2,
  );
  await page.click("#next");
  await page.waitForFunction(
    () =>
      Math.abs(
        document.querySelector("#video").currentTime -
          document.querySelector("#peer").currentTime,
      ) < 0.04,
  );
  await page.click("#review");
  await page.click("#compare");
  await page.waitForFunction(
    () =>
      !document.querySelector("#comparison").hidden ||
      document.querySelector("#error").textContent,
  );
  assert.equal(await page.innerText("#error"), "");
  await page.waitForFunction(
    () => document.querySelector("#peer").readyState >= 2,
  );
  assert.equal(
    await page.locator("#peer").evaluate((v) => v.currentSrc),
    originalSource,
  );
  assert(await page.isVisible("#peerOverlay"));
  await snap("comparison");
  await page.check("#previewBlur");
  await page.click("#swap");
  await page.waitForFunction(() =>
    document.querySelector("#metrics").textContent.includes("GeoVision"),
  );
  assert(await page.isChecked("#previewBlur"));
  await page.waitForFunction(() =>
    ["video", "peer"].every((id) =>
      document.getElementById(id).currentSrc.endsWith("/files/review.mp4"),
    ),
  );
  await page.uncheck("#previewBlur");
  await page.click("#review");
  await page.selectOption("#mapLayer", "semantic_png");
  await page.waitForFunction(() =>
    document.querySelector("#legend").textContent.includes("vegetation"),
  );
  await tab("exports");
  for (const [id, name] of [
    ["mp4", "result.mp4"],
    ["csv", "frames.csv"],
    ["json", "frames.ndjson"],
    ["report", "report.json"],
    ["siteFile", "survey.geojson"],
  ]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#" + id),
    ]);
    await download.saveAs(path.join(out, name));
  }
  const summary = JSON.parse(
    await fs.readFile(path.join(out, "report.json"), "utf8"),
  );
  assert.equal(summary.stats.frames, 157);
  assert(summary.options.faces && summary.options.vehicles);
  assert.equal(summary.frames_with_position, 0);
  await page.selectOption("#compareModel", "yolo");
  await page.click("#compare");
  await page.waitForFunction(() =>
    document.querySelector("#peerName").textContent.includes("YOLO11n"),
  );
  await page.click("#swap");
  await page.waitForFunction(() =>
    document.querySelector("#metrics").textContent.includes("YOLO11n"),
  );
  assert.equal(await page.locator("#model").inputValue(), "yolo");
  assert(await page.isHidden("#mapLayer"));
  await remove();
  console.log(
    "Cancellation, offline playback, inspection, split, comparison and downloads passed",
  );
  await upload("curve");
  const attach = async (id, name, data) =>
    page.locator("#" + id).setInputFiles({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(data),
    });
  await attach(
    "telemetry",
    "fixes.csv",
    "t,lat,lon,accuracy_m,speed_mps\n0,42,-83,5,10\n.5,42.000045,-83,5,10\n1,42.00009,-83,5,10",
  );
  await attach(
    "roads",
    "lines.geojson",
    JSON.stringify({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "test",
          geometry: {
            type: "LineString",
            coordinates: [
              [-83.00002, 42],
              [-83.00002, 42.001],
            ],
          },
        },
      ],
    }),
  );
  await attach(
    "calibration",
    "camera.json",
    JSON.stringify({ height_m: 1.5, pitch_deg: 1, focal_px: 520 }),
  );
  await page.waitForFunction(() =>
    document.querySelector("#cameraStatus").textContent.includes("loaded"),
  );
  await page.check("#location");
  await run();
  await tab("route");
  await page.waitForFunction(() =>
    document.querySelector("#fix").textContent.includes("test"),
  );
  await page.click("#routeMap", {
    position: await page
      .locator("#routeMap")
      .evaluate((el) => ({ x: el.clientWidth / 2, y: el.clientHeight / 2 })),
  });
  await page.waitForFunction(
    () => Math.abs(document.querySelector("#video").currentTime - 0.5) < 0.05,
  );
  await snap("map-fixture");
  await page.click("#original");
  await page.click("#next");
  await page.waitForFunction(() =>
    document.querySelector("#count").textContent.startsWith("Frame 7 "),
  );
  await page.click("#review");
  await tab("audit");
  await page.click("#original");
  await page.waitForFunction(() =>
    document.querySelector("#video").currentSrc.startsWith("blob:"),
  );
  await page.locator("#evidence button").nth(1).click();
  await page.locator("#evidence canvas").waitFor({ timeout: 15000 });
  assert.match(await page.innerText("#evidence"), /Frame 2 · 0.100 s/);
  await page.selectOption("#evidence select", "Confirmed by reviewer");
  const [reviewed] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#reviewed"),
  ]);
  await reviewed.saveAs(path.join(out, "checked.geojson"));
  const audited = JSON.parse(
    await fs.readFile(path.join(out, "checked.geojson"), "utf8"),
  );
  assert.equal(
    audited.features[0].properties.review_status,
    "Confirmed by reviewer",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await checkWidth();
  await snap("review-mobile");
  await page.click("#original");
  await page.waitForFunction(() =>
    document.querySelector("#video").currentSrc.startsWith("blob:"),
  );
  await tab("exports");
  page.once("dialog", (d) => d.accept());
  await page.click("#clear");
  await page.locator("#run").waitFor();
  for (const control of ["prev", "next", "split", "review"])
    assert(
      await page.isDisabled("#" + control),
      control + " requires completed results",
    );
  await page.selectOption("#profile", "fast");
  await run();
  assert(await page.isDisabled("#future"));
  assert(await page.isDisabled("#cues"));
  assert(await page.isEnabled("#next"));
  await page.click("#again");
  assert(await page.isDisabled("#next"));
  await page.selectOption("#profile", "detail");
  await run();
  assert(await page.isDisabled("#compare"));
  assert(await page.isEnabled("#next"));
  assert.match(await page.innerText("#pairStatus"), /Balanced/);
  await remove();
  console.log(
    "GPS synchronization, map match, camera JSON, human review and cleanup passed",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  await fs.writeFile(
    path.join(out, "ui.json"),
    JSON.stringify(metrics, null, 2),
  );
} catch (e) {
  console.log(
    errors,
    remote,
    await page
      .locator("#error")
      .textContent()
      .catch(() => null),
  );
  await snap("failed");
  throw e;
} finally {
  await browser.close();
}
