// Freeze the exact old camera for a second render of the same geographic scene.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
const [before, after, output] = process.argv.slice(2);
if (!before || !after || !output)
  throw Error("Pass baseline URL, candidate URL and output directory.");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const poses = {};
  for (const [prefix, origin] of [
    ["before", before],
    ["after", after],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    await ctx.addInitScript((side) => {
      localStorage.setItem(
        "sherpai.realworld.graphics",
        side === "before" ? "Balanced" : "Reality View",
      );
      const events = new EventTarget();
      window.__THREE_DEVTOOLS__ = events;
      events.addEventListener("observe", ({ detail: r }) => {
        if (!r.isWebGLRenderer || !r.domElement?.matches?.(".rw-world")) return;
        const render = r.render;
        let fixedCamera;
        r.render = function (scene, camera) {
          if (
            !r.getRenderTarget() &&
            camera.isPerspectiveCamera &&
            scene.isScene &&
            scene.children.length > 6
          ) {
            const target = window.referencePose;
            if (target) {
              if (!fixedCamera) fixedCamera = camera.clone();
              fixedCamera.position.fromArray(target.position);
              fixedCamera.quaternion.fromArray(target.rotation);
              fixedCamera.projectionMatrix.fromArray(target.projection);
              fixedCamera.projectionMatrixInverse
                .copy(fixedCamera.projectionMatrix)
                .invert();
              fixedCamera.updateMatrixWorld(true);
              camera = fixedCamera;
            }
            window.presentedPose = {
              position: camera.position.toArray(),
              rotation: camera.quaternion.toArray(),
              projection: camera.projectionMatrix.toArray(),
            };
          }
          const result = render.call(this, scene, camera);
          if (
            window.requestCapture &&
            !r.getRenderTarget() &&
            camera.isPerspectiveCamera &&
            scene.children.length > 6
          ) {
            const resolve = window.requestCapture;
            window.requestCapture = null;
            resolve(r.domElement.toDataURL("image/jpeg", 0.88).split(",")[1]);
          }
          return result;
        };
      });
    }, prefix);
    const page = await ctx.newPage();
    await page.goto(new URL("/maps/realworld-simulation", origin).href);
    await page
      .locator(".rw-world[data-ready=true]")
      .waitFor({ timeout: 45000 });
    if (prefix === "after")
      await page
        .getByRole("combobox", { name: "Rendering profile", exact: true })
        .selectOption("Reality View");
    for (const [name, at, mode, hour, weather] of [
      ["campus", [-83.73825, 42.27695], "Overview", 14, "clear"],
      ["main-street", [-83.74852, 42.27952], "Drive", 14, "clear"],
      ["rain", [-83.74852, 42.27952], "Drive", 14, "rain"],
      ["night", [-83.74852, 42.27952], "Drive", 22, "clear"],
    ]) {
      await page.evaluate(() => {
        window.referencePose = null;
      });
      const search = page.getByLabel("Find a location", { exact: true });
      await search.fill(at.join(","));
      await search.press("Enter");
      await page
        .getByRole("button", { name: at.join(","), exact: true })
        .click();
      await page.waitForFunction(
        (s) => document.querySelector(".rw-world").dataset.sceneCenter === s,
        at.join(","),
      );
      await page.getByRole("button", { name: mode, exact: true }).click();
      await page.getByLabel("Weather", { exact: true }).selectOption(weather);
      await page.getByLabel("Time of day", { exact: true }).fill(String(hour));
      await page
        .getByRole("button", { name: "Hide panel", exact: true })
        .click();
      await page.waitForTimeout(1800);
      await page.waitForFunction(() => !!window.presentedPose);
      if (prefix === "before")
        poses[name] = await page.evaluate(() => window.presentedPose);
      else {
        await page.evaluate((p) => {
          window.referencePose = p;
        }, poses[name]);
        await page.waitForFunction(
          (p) => JSON.stringify(window.presentedPose) === JSON.stringify(p),
          poses[name],
        );
      }
      // Only the 3D buffer, no DOM labels projected from a different camera.
      const image = await page.evaluate(
        () =>
          new Promise((resolve) => {
            window.requestCapture = resolve;
          }),
      );
      await writeFile(
        output + "/" + name + "-" + prefix + ".jpg",
        Buffer.from(image, "base64"),
      );
      await page
        .getByRole("button", { name: "Show panel", exact: true })
        .click();
      console.log(prefix, name);
    }
    await ctx.close();
  }
  await writeFile(
    output + "/camera-matrices.json",
    JSON.stringify(poses, null, 2) + "\n",
  );
} finally {
  await browser.close();
}
