import { PerspectiveCamera, Vector3 } from "three";
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base =
  "https://raw.githubusercontent.com/effekseer/EffekseerForWebGL/accb827e32e60d3986fe9924237ebe81d98b55f0/docs/";
const dir = "generated/particles/";
await mkdir(dir, { recursive: true });
const paths = {
  "engine.js": "effekseer.js",
  "engine.wasm": "effekseer.wasm",
  "ring.efk": "Resources/Simple_Ring_Shape1.efk",
};
for (const [name, source] of Object.entries(paths)) {
  const response = await fetch(base + source);
  if (!response.ok) throw Error(response.statusText);
  await writeFile(dir + name, new Uint8Array(await response.arrayBuffer()));
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name)
      return route.fulfill({
        body: '<canvas width="256" height="256"></canvas><script src="/engine.js"></script>',
        contentType: "text/html",
      });
    if (!Object.hasOwn(paths, name)) return route.abort();
    return route.fulfill({
      path: dir + name,
      contentType: name.endsWith("wasm")
        ? "application/wasm"
        : name.endsWith("js")
          ? "text/javascript"
          : "application/octet-stream",
    });
  });
  await page.goto("https://particle.test");
  const camera = new PerspectiveCamera(30, 1, 1, 1000);
  camera.position.set(20, 20, 20);
  camera.lookAt(new Vector3());
  camera.updateMatrixWorld();
  const pixels = await page.evaluate(
    async ({ projection, view }) => {
      await new Promise((ok, fail) =>
        effekseer.initRuntime("/engine.wasm", ok, fail),
      );
      const gl = document
        .querySelector("canvas")
        .getContext("webgl", { preserveDrawingBuffer: true });
      const ctx = effekseer.createContext();
      ctx.init(gl);
      let effect;
      await new Promise((ok, fail) => {
        effect = ctx.loadEffect("/ring.efk", 1, ok, fail);
      });
      ctx.play(effect, 0, 0, 0);
      ctx.setProjectionMatrix(projection);
      ctx.setCameraMatrix(view);
      gl.clearColor(0, 0, 0, 1);
      for (let i = 0; i < 30; i++) {
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        ctx.update(1);
        ctx.draw();
        const rgba = new Uint8Array(256 * 256 * 4);
        gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        let lit = 0;
        for (let j = 0; j < rgba.length; j += 4)
          if (rgba[j] + rgba[j + 1] + rgba[j + 2] > 0) lit++;
        if (lit) return lit;
      }
      return 0;
    },
    {
      projection: camera.projectionMatrix.elements,
      view: camera.matrixWorldInverse.elements,
    },
  );
  if (!pixels) throw Error("No visible effect pixels");
  console.log({ pixels });
} finally {
  await browser.close();
}
