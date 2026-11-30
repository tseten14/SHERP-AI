// Save equal-pose landmark views from the live simulation. Playwright runs headless.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const [origin, folder, profile = "Reality+"] = process.argv.slice(2);
if (!origin || !folder)
  throw Error(
    "Pass a local app origin, output directory and rendering profile.",
  );
const captures = [
  {
    name: "burton-carillon",
    at: "-83.7387143,42.2794461",
    eye: [36, 22, 67],
    target: [0, 32, 0],
  },
  {
    name: "angell-portico",
    at: "-83.740164,42.27682",
    eye: [-62, 5.4, 14],
    target: [2, 9, 0],
  },
];
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 695 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript((profile) => {
    localStorage.setItem("sherpai.realworld.graphics", profile);
    const events = new EventTarget();
    window.__THREE_DEVTOOLS__ = events;
    events.addEventListener("observe", ({ detail: r }) => {
      if (!r.isWebGLRenderer || !r.domElement?.matches(".rw-world")) return;
      const draw = r.render;
      let fixed;
      r.render = function (scene, cam) {
        const main =
          !r.getRenderTarget() &&
          cam.isPerspectiveCamera &&
          scene.isScene &&
          scene.children.length > 6;
        if (main && window.landmarkPose) {
          const { eye, target } = window.landmarkPose;
          fixed ??= cam.clone();
          fixed.position.fromArray(eye);
          fixed.lookAt(...target);
          fixed.fov = 48;
          fixed.aspect = cam.aspect;
          fixed.updateProjectionMatrix();
          fixed.updateMatrixWorld(true);
          cam = fixed;
        }
        const result = draw.call(r, scene, cam);
        if (main && window.captureLandmark && window.landmarkPose) {
          window.captureLandmark(
            r.domElement.toDataURL("image/jpeg", 0.92).split(",")[1],
          );
          window.captureLandmark = null;
        }
        return result;
      };
    });
  }, profile);
  await page.goto(new URL("/maps/realworld-simulation", origin).href);
  await page.locator(".rw-world[data-ready=true]").waitFor({ timeout: 65000 });
  const control = page.getByLabel("Rendering profile", { exact: true });
  if (!(await control.isVisible()))
    await page.getByText("Layers & graphics", { exact: true }).click();
  await control.selectOption(profile);
  for (const capture of captures) {
    await page.evaluate(() => {
      window.landmarkPose = null;
    });
    const location = page.getByLabel("Find a location", { exact: true });
    await location.fill(capture.at);
    await location.press("Enter");
    await page.getByRole("button", { name: capture.at, exact: true }).click();
    await page.waitForFunction(
      (at) => document.querySelector(".rw-world")?.dataset.sceneCenter === at,
      capture.at,
      { timeout: 65000 },
    );
    await page.evaluate((pose) => {
      window.landmarkPose = pose;
    }, capture);
    await page.waitForTimeout(1500);
    const data = await page.evaluate(
      () =>
        new Promise((resolve) => {
          window.captureLandmark = resolve;
        }),
    );
    await writeFile(
      path.join(folder, capture.name + ".jpg"),
      Buffer.from(data, "base64"),
    );
    console.log("Saved", capture.name);
  }
  if (errors.length) throw Error(errors.join("\n"));
} finally {
  await browser.close();
}
