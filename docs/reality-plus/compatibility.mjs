import { chromium, webkit } from "playwright";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const [origin, output] = process.argv.slice(2);
if (!origin || !output) throw Error("Pass local origin and output JSON path.");
const results = [];
for (const [name, engine, viewport] of [
  ["touch-chromium", chromium, { width: 390, height: 844 }],
  ["desktop-webkit", webkit, { width: 1366, height: 768 }],
]) {
  const touch = name === "touch-chromium";
  const browser = await engine.launch({
    headless: true,
    ...(engine === chromium
      ? { args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"] }
      : {}),
  });
  try {
    const page = await browser.newPage({
      viewport,
      hasTouch: touch,
      isMobile: touch,
      deviceScaleFactor: 1,
    });
    const errors = [],
      losses = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && /WebGL|THREE|shader|GLSL/i.test(m.text()))
        errors.push(m.text());
    });
    await page.exposeFunction("onLoss", () => losses.push(Date.now()));
    await page.addInitScript(() =>
      document.addEventListener(
        "webglcontextlost",
        (e) => {
          if (e.target.matches?.(".rw-world")) window.onLoss();
        },
        true,
      ),
    );
    const resp = await page.goto(
      new URL("/maps/realworld-simulation", origin).href,
    );
    const match = (await resp.text()).match(/\\"b\\":\\"([^"\\]+)/);
    const buildId = match?.[1];
    if (!buildId) throw Error("Production build ID unavailable");
    const canvas = page.locator(".rw-world[data-ready=true]");
    await canvas.waitFor({ timeout: 60000 });
    const initial = await canvas.elementHandle(),
      profile = page.getByLabel("Rendering profile", { exact: true });
    const show = page.getByRole("button", { name: "Show panel", exact: true });
    if (await show.isVisible()) await show.click();
    if (!(await profile.isVisible()))
      await page.getByText("Layers & graphics", { exact: true }).click();
    const defaultProfile = await profile.inputValue();
    if (touch) assert.equal(defaultProfile, "Balanced");
    for (const [quality, mode] of [
      ["Reality+", "Drive"],
      ["Low", "Drone"],
      ["Balanced", "Overview"],
    ]) {
      await profile.selectOption(quality);
      await page.getByRole("button", { name: mode, exact: true }).click();
      await page.waitForTimeout(650);
      assert.equal(await profile.inputValue(), quality);
      assert.ok(await canvas.evaluate((node, ref) => node === ref, initial));
    }
    const layout = await page.evaluate(() => ({
      pageWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      canvasWidth: document.querySelector(".rw-world").clientWidth,
      canvasHeight: document.querySelector(".rw-world").clientHeight,
    }));
    assert.ok(layout.canvasWidth > 0 && layout.canvasHeight > 0);
    assert.ok(layout.pageWidth <= layout.viewport + 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(losses, []);
    results.push({
      name,
      browser: browser.version(),
      buildId,
      defaultProfile,
      layout,
      errors,
      losses,
      stableCanvas: true,
    });
  } catch (e) {
    results.push({
      name,
      browser: browser.version(),
      error: e.message.slice(0, 1200),
    });
  } finally {
    await browser.close();
  }
}
await writeFile(output, JSON.stringify(results, null, 2) + "\n");
console.log(JSON.stringify(results));
if (results.some((r) => r.error)) process.exitCode = 1;
