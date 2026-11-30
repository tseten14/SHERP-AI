import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const [origin, prefix, driver] = process.argv.slice(2);
if (!origin || !prefix)
  throw Error("Pass the local server URL and output prefix.");
const browser = await chromium.launch({
  headless: true,
  args:
    driver === "metal"
      ? ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 720 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && /WebGL|THREE|GLSL/i.test(msg.text()))
      errors.push(msg.text());
  });
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  await page.locator(".rw-world[data-ready=true]").waitFor({ timeout: 50000 });
  await page.getByRole("button", { name: "Drone", exact: true }).click();
  await page.getByLabel("Simulated traffic", { exact: true }).selectOption("2");
  await page.getByLabel("Simulated perception", { exact: true }).check();
  await page.getByLabel("Weather", { exact: true }).selectOption("snow");
  const cdp = await page.context().newCDPSession(page);
  const cpuThrottle = driver === "metal" ? 1 : 4;
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  const samples = [];
  const start = Date.now();
  async function sample() {
    const stats = await page.locator(".rw-credits").textContent();
    const heap = await cdp.send("Runtime.getHeapUsage");
    samples.push({
      seconds: Math.round((Date.now() - start) / 1000),
      coordinate: await page
        .locator(".rw-world")
        .getAttribute("data-coordinates"),
      heapMB: +(heap.usedSize / 1048576).toFixed(1),
      engine: stats.match(
        /[\d.]+ fps · p95 [\d.]+ ms · [\d,]+ draws · [\d,]+ triangles\s*· [\d,]+ GPU geometries/,
      )?.[0],
    });
  }
  for (let i = 0; i < 12; i++) {
    await page
      .getByRole("combobox", { name: "Camera", exact: true })
      .selectOption(i % 2 ? "Follow" : "Pilot view");
    await page
      .getByLabel("Weather", { exact: true })
      .selectOption(["rain", "snow", "overcast", "clear"][i % 4]);
    await page.locator(".rw-world").focus();
    const key = i < 2 ? "Space" : i < 7 ? "KeyW" : "KeyD";
    await page.keyboard.down(key);
    await page.waitForTimeout(2500);
    await page.keyboard.up(key);
    if (i % 2 === 0) await sample();
  }
  await page.getByRole("button", { name: "Drive", exact: true }).click();
  for (const name of [
    "Cinematic",
    "Free orbit",
    "Overhead",
    "Driver view",
    "Chase",
  ]) {
    await page
      .getByRole("combobox", { name: "Camera", exact: true })
      .selectOption(name);
    await page.waitForTimeout(900);
  }
  await page.getByRole("button", { name: "Hide panel" }).click();
  await page.screenshot({ path: prefix + ".jpg", type: "jpeg", quality: 80 });
  await page.waitForTimeout(60000);
  await sample();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const result = {
    durationSeconds: Math.round((Date.now() - start) / 1000),
    cpuThrottle,
    graphics:
      driver === "metal"
        ? "headless Chromium with ANGLE Metal"
        : "headless Chromium with SwiftShader",
    scenario:
      "Busy traffic, perception, manual flight, twelve camera/weather switches and five driving perspectives",
    samples,
    errors,
  };
  await writeFile(prefix + ".json", JSON.stringify(result, null, 2) + "\n");
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
