// Freeze the exact old camera for a second render of the same geographic scene.
import { chromium } from "playwright";
import { mkdir, writeFile, readFile } from "node:fs/promises";
const [side, url, output] = process.argv.slice(2);
if (!["before", "after"].includes(side) || !url || !output)
  throw Error("Pass before|after, local origin and output directory.");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const poses =
    side === "before"
      ? {}
      : JSON.parse(await readFile(output + "/camera-matrices.json", "utf8"));
  const prefix = side,
    origin = url;
  const result = [],
    errors = [];
  {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    await ctx.addInitScript(() => {
      localStorage.setItem("sherpai.realworld.graphics", "Reality View");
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
            if (window.inspectActor) {
              // An additional inspection image uses a nearby viewpoint. Matched images retain the original pose.
              const aim = camera.position
                .clone()
                .fromArray(window.inspectActor.position);
              const isPerson = window.inspectActor.kind === "pedestrian";
              aim.y += isPerson ? 0.9 : 0.4;
              const towardsViewer = camera.position.clone().sub(aim);
              towardsViewer.y = 0;
              towardsViewer.normalize().multiplyScalar(isPerson ? 5 : 11);
              const close = camera.clone();
              close.position.copy(aim).add(towardsViewer);
              close.position.y += 1.2;
              close.lookAt(aim);
              close.updateMatrixWorld(true);
              camera = close;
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
            const actors = [];
            const details = scene.getObjectByName("Authored street actors");
            for (const group of details?.children ?? []) {
              if (!group.visible) continue;
              const part = group.children.find(
                (m) => m.isInstancedMesh && m.count,
              );
              // A distant fleet mesh represents reduced silhouettes, excluded from near-detail counts.
              if (part?.name.endsWith(" silhouette")) continue;
              const locations = [];
              if (part) {
                part.geometry.computeBoundingSphere();
                for (let i = 0; i < part.count; i++) {
                  const matrix = camera.matrixWorld.clone();
                  part.getMatrixAt(i, matrix);
                  locations.push(
                    part.geometry.boundingSphere.center
                      .clone()
                      .applyMatrix4(matrix)
                      .applyMatrix4(part.matrixWorld),
                  );
                }
              } else if (group.userData.actorId !== undefined) {
                locations.push(group.getWorldPosition(camera.position.clone()));
              }
              for (const point of locations) {
                const metres = point.distanceTo(camera.position);
                const position = point.toArray();
                const ndc = point.project(camera);
                actors.push({
                  position,
                  kind: part?.name.split(" ")[0] ?? "pedestrian",
                  metres: Math.round(metres),
                  inView:
                    Math.abs(ndc.x) <= 1 &&
                    Math.abs(ndc.y) <= 1 &&
                    ndc.z >= -1 &&
                    ndc.z <= 1,
                });
              }
            }
            resolve({
              image: r.domElement.toDataURL("image/jpeg", 0.88).split(",")[1],
              actors,
              scenePopulation: {
                ...document.querySelector("[data-vehicles]")?.dataset,
              },
            });
          }
          return result;
        };
      });
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (/Shader Error|VALIDATE_STATUS|WebGL: INVALID/.test(msg.text()))
        errors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.url().includes("/realworld/mobility/") && !res.ok())
        errors.push(res.status() + " " + new URL(res.url()).pathname);
    });
    await page.goto(new URL("/maps/realworld-simulation", origin).href);
    await page
      .locator(".rw-world[data-ready=true]")
      .waitFor({ timeout: 45000 });
    await page
      .getByRole("combobox", { name: "Rendering profile", exact: true })
      .selectOption("Reality View");
    for (const [name, at, mode, hour, weather] of [
      ["campus", [-83.73825, 42.27695], "Overview", 14, "clear"],
      ["main-street", [-83.74852, 42.27952], "Drive", 14, "clear"],
      ["campus-drone", [-83.73825, 42.27695], "Drone", 14, "clear"],
      ["campus-walk", [-83.73825, 42.27695], "Walk", 14, "clear"],
      ["residential", [-83.7328, 42.2677], "Drive", 14, "clear"],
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
        Buffer.from(image.image, "base64"),
      );
      if (
        side === "after" &&
        (name === "main-street" || name === "campus-walk")
      ) {
        const person = name === "campus-walk";
        const nearby = image.actors
          .filter((a) => (a.kind === "pedestrian") === person)
          .sort(
            (a, b) =>
              Number(b.inView) - Number(a.inView) || a.metres - b.metres,
          )[0];
        if (nearby) {
          const close = await page.evaluate(
            (actor) =>
              new Promise((resolve) => {
                window.inspectActor = actor;
                window.requestCapture = resolve;
              }),
            nearby,
          );
          await page.evaluate(() => {
            window.inspectActor = null;
          });
          await writeFile(
            output + "/" + name + "-inspection.jpg",
            Buffer.from(close.image, "base64"),
          );
        }
      }
      await page
        .getByRole("button", { name: "Show panel", exact: true })
        .click();
      result.push({
        name,
        center: at,
        mode,
        hour,
        weather,
        population: image.scenePopulation,
        detailActors: image.actors,
      });
      console.log(prefix, name, image.scenePopulation);
    }
    await ctx.close();
  }
  await writeFile(
    output + "/" + side + "-scenes.json",
    JSON.stringify({ result, errors }, null, 2) + "\n",
  );
  if (errors.length) throw new Error(errors.join("\n"));
  if (side === "before")
    await writeFile(
      output + "/camera-matrices.json",
      JSON.stringify(poses, null, 2) + "\n",
    );
} finally {
  await browser.close();
}
