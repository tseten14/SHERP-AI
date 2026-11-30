import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const [origin, output, profile = "Reality View", mode = "Drive"] =
  process.argv.slice(2);
if (!origin || !output)
  throw Error("Pass an application URL and an output .webm path.");
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 720 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && /WebGL|THREE|shader|GLSL/i.test(m.text()))
      errors.push(m.text());
  });
  const resp = await page.goto(
    new URL("/maps/realworld-simulation", origin).href,
  );
  const match = (await resp.text()).match(/\\"b\\":\\"([^"\\]+)/);
  const buildId = match?.[1];
  if (!buildId) throw Error("Production build ID unavailable");
  const canvas = page.locator(".rw-world[data-ready=true]");
  await canvas.waitFor({ timeout: 60000 });
  if (!(await page.getByLabel("Rendering profile").isVisible()))
    await page.getByText("Layers & graphics", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Rendering profile" })
    .selectOption(profile);
  await page
    .getByRole("checkbox", { name: "Show viewport overlays" })
    .uncheck();
  await page.getByText("Layers & graphics", { exact: true }).click();

  const coordinate = "-83.74852,42.27952";
  const search = page.getByLabel("Find a location", { exact: true });
  await search.fill(coordinate);
  await search.press("Enter");
  await page.getByRole("button", { name: coordinate, exact: true }).click();
  await page.waitForFunction(
    (c) => document.querySelector(".rw-world")?.dataset.sceneCenter === c,
    coordinate,
  );
  await page.getByLabel("Scene radius").selectOption("100");
  await canvas.waitFor({ timeout: 35000 });
  await page.getByRole("button", { name: mode, exact: true }).click();
  await page.getByLabel("Time of day", { exact: true }).fill("15");
  await page.getByRole("button", { name: "Hide panel", exact: true }).click();
  await canvas.focus();
  await page.waitForTimeout(800);
  const before = await canvas.getAttribute("data-coordinates");
  const recording = page.evaluate(async () => {
    const stream = document.querySelector(".rw-world").captureStream(24);
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8"].find(
      MediaRecorder.isTypeSupported,
    );
    const recorder = new MediaRecorder(stream, {
      mimeType: type,
      videoBitsPerSecond: 2000000,
    });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const result = new Promise(
      (resolve) =>
        (recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.readAsDataURL(new Blob(chunks, { type: "video/webm" }));
        }),
    );
    recorder.start();
    setTimeout(() => recorder.stop(), 7000);
    return result;
  });
  await page.waitForTimeout(1200);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(3000);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.down("Space");
  await page.waitForTimeout(900);
  await page.keyboard.up("Space");
  const video = Buffer.from(await recording, "base64");
  const after = await canvas.getAttribute("data-coordinates");
  const [lon, lat] = before.split(",").map(Number),
    [endLon, endLat] = after.split(",").map(Number);
  const metres = Math.hypot((endLon - lon) * 82370, (endLat - lat) * 111080);
  const [originLon, originLat] = coordinate.split(",").map(Number);
  const distanceFromScene = Math.hypot(
    (endLon - originLon) * 82370,
    (endLat - originLat) * 111080,
  );
  if (!(metres > 4 && metres < 90 && distanceFromScene < 100))
    throw Error(
      mode +
        " left the demonstration scene or did not move: " +
        before +
        " to " +
        after,
    );
  if (errors.length) throw Error(errors.join("\n"));
  await writeFile(output, video);
  console.log(
    JSON.stringify({
      start: before,
      end: after,
      travelledMetres: Math.round(metres),
      buildId,
      mode,
      profile,
      sceneCenterAtEnd: await canvas.getAttribute("data-scene-center"),
      errors,
      telemetry: await page.locator(".rw-credits").textContent(),
    }),
  );
} finally {
  await browser.close();
}
