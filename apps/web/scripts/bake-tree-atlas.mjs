// Bake three-axis depth slices of Poly Haven's CC0 Tree Small 02. The source
// tree is used offline only. See public/realworld/REALITY_ASSETS.md.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import sharp from "sharp";
const require = createRequire(import.meta.url);
const threeRoot = resolve(require.resolve("three"), "../..");
const [sourceDir, output] = process.argv.slice(2);
if (!sourceDir || !output)
  throw Error(
    "Pass a directory containing tree.gltf, its external resources and leaves-alpha.png, and an output WebP path",
  );
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>',
    );
    return;
  }
  const engine = url.pathname.startsWith("/three/");
  const root = resolve(engine ? threeRoot : sourceDir);
  const path = resolve(
    root,
    "." + (engine ? url.pathname.slice(6) : url.pathname),
  );
  if (!path.startsWith(root + sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    await stat(path);
    res.setHeader(
      "Content-Type",
      path.endsWith(".js")
        ? "application/javascript"
        : "application/octet-stream",
    );
    createReadStream(path).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
  });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:" + server.address().port);
  const png = await page.evaluate(async () => {
    const T = await import("three"),
      { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
    const tree = (await new GLTFLoader().loadAsync("/tree.gltf")).scene;
    const mask = await new T.TextureLoader().loadAsync("/leaves-alpha.png");
    mask.flipY = false;
    const renderer = new T.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(384, 384, false);
    renderer.setClearColor(0, 0);
    renderer.localClippingEnabled = true;
    const scene = new T.Scene();
    scene.add(tree);
    const bounds = new T.Box3().setFromObject(tree),
      size = bounds.getSize(new T.Vector3());
    const s = 0.94 / Math.max(size.x, size.y, size.z);
    tree.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-s);
    tree.scale.setScalar(s);
    const light = new T.DirectionalLight(0xfff6e8, 1.95);
    light.position.set(-3, 7, 4);
    scene.add(light, new T.HemisphereLight(0xdfeaff, 0x6b6156, 1.7));
    const materials = [];
    tree.traverse((obj) => {
      if (!obj.isMesh) return;
      const m = obj.material;
      if (m.name.toLowerCase().includes("lea") || m.transparent) {
        m.alphaMap = mask;
        m.alphaTest = 0.36;
        m.transparent = false;
        m.side = T.DoubleSide;
      }
      materials.push(m);
    });
    const atlas = document.createElement("canvas");
    atlas.width = 384 * 7;
    atlas.height = 384 * 3;
    const ctx = atlas.getContext("2d");
    const camera = new T.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 6);
    for (const [row, axis] of [
      [0, [0, 0, 1]],
      [1, [1, 0, 0]],
      [2, [0, 1, 0]],
    ]) {
      const forward = new T.Vector3(...axis);
      camera.position.copy(forward).multiplyScalar(2);
      camera.up.set(0, row === 2 ? 0 : 1, row === 2 ? -1 : 0);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      for (let i = 0; i < 7; i++) {
        const planes =
          i === 6
            ? []
            : [
                new T.Plane(forward, i / -6 + 0.5),
                new T.Plane(forward.clone().negate(), (i + 1) / 6 - 0.5),
              ];
        for (const m of materials) {
          m.clippingPlanes = planes;
          m.needsUpdate = true;
        }
        renderer.render(scene, camera);
        ctx.drawImage(renderer.domElement, i * 384, row * 384);
      }
    }
    return atlas.toDataURL("image/png").split(",")[1];
  });
  await sharp(Buffer.from(png, "base64"))
    .webp({ quality: 91, alphaQuality: 98 })
    .toFile(output);
  console.log("Baked foliage atlas", (await stat(output)).size, "bytes");
} finally {
  await browser?.close();
  server.close();
}
