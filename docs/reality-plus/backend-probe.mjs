// Offline renderer feasibility check. No app build, deployment or remote service.
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import ts from "typescript";

const out = process.argv[2] || "docs/reality-plus/reference";
const root = "apps/web/public/realworld/skyline-v1";
const manifest = JSON.parse(await readFile(join(root, "manifest.json")));
const tile = "4-3";
const source = manifest.tiles[tile];
const buildings = JSON.parse(await readFile(join(root, source)));
const [column, row] = tile.split("-").map(Number);
const origin = [
  manifest.bounds[0] + column * manifest.step,
  manifest.bounds[1] + row * manifest.step,
];
const center = origin.map((v) => v + manifest.step / 2);
const inputs = { buildings, origin, center, scale: manifest.scale };
const modules = new Map([
  [
    "/",
    {
      contentType: "text/html",
      body: '<!doctype html><style>*{margin:0}</style><script type="importmap">{"imports":{"three":"/three.module.js"}}</script>',
    },
  ],
]);
for (const name of [
  "three.module.js",
  "three.core.js",
  "three.webgpu.js",
  "three.tsl.js",
])
  modules.set("/" + name, {
    contentType: "application/javascript",
    body: await readFile(join("node_modules/three/build", name)),
  });
for (const name of ["skyline", "geo"]) {
  const source = await readFile(
    "apps/web/src/features/realworld/" + name + ".ts",
    "utf8",
  );
  modules.set("/" + name, {
    contentType: "application/javascript",
    body: ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    }).outputText,
  });
}
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
const measurements = [];
try {
  for (const backend of ["webgl2", "webgpu", "webgpu", "webgl2"]) {
    const ctx = await browser.newContext({
      viewport: { width: 640, height: 480 },
      deviceScaleFactor: 1,
    });
    await ctx.route("**/*", async (route) => {
      const asset = modules.get(new URL(route.request().url()).pathname);
      await route.fulfill(
        asset
          ? { status: 200, ...asset }
          : { status: 404, body: "Unavailable" },
      );
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://localhost:8912/");
    const sample = await page.evaluate(
      async ({ backend, inputs }) => {
        const gpu = backend === "webgpu";
        const adapter = gpu ? await navigator.gpu?.requestAdapter() : null;
        if (gpu && !adapter) return { available: false };
        const THREE = await import(
          gpu ? "/three.webgpu.js" : "/three.module.js"
        );
        const { skylineGeometry } = await import("/skyline");
        const { buildings, origin, scale, center } = inputs;
        const geometry = skylineGeometry(buildings, origin, scale, {
          center,
          radius: 0,
          activeIds: new Set(),
          ground: () => 0,
        });
        const begin = performance.now();
        const r = gpu
          ? new THREE.WebGPURenderer({ antialias: false })
          : new THREE.WebGLRenderer({ antialias: false });
        if (gpu) await r.init();
        if (gpu && !r.backend.isWebGPUBackend)
          return { available: false, fellBack: true };
        r.setSize(640, 480);
        document.body.appendChild(r.domElement);
        const gl = gpu ? null : r.getContext(),
          ext = gl?.getExtension("WEBGL_debug_renderer_info");
        const renderer = gpu
          ? adapter.info?.architecture
          : ext
            ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
            : gl.getParameter(gl.RENDERER);
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0xbac6c9);
        scene.add(
          new THREE.Mesh(
            geometry,
            new THREE.MeshLambertMaterial({
              vertexColors: true,
              side: THREE.DoubleSide,
            }),
          ),
        );
        scene.add(new THREE.HemisphereLight(0xfffbf0, 0x515652, 2));
        const light = new THREE.DirectionalLight(0xffedd8, 2);
        light.position.set(-190, 240, 100);
        scene.add(light);
        const camera = new THREE.PerspectiveCamera(49, 640 / 480, 1, 1900);
        camera.position.set(220, 250, 355);
        camera.lookAt(0, 0, 0);
        const draw = () => r.render(scene, camera);
        const finish = async () =>
          gpu
            ? await r.backend.device.queue.onSubmittedWorkDone()
            : gl.finish();
        draw();
        await finish();
        const initialReadyMs = performance.now() - begin;
        const samples = [],
          submits = [];
        const next = () => new Promise(requestAnimationFrame);
        for (let i = 0; i < 150; i++) {
          await next();
          const start = performance.now();
          draw();
          const end = performance.now();
          if (i >= 25) {
            samples.push(start);
            submits.push(end - start);
          }
        }
        await finish();
        const stats = (arr) => {
          arr = arr.toSorted((a, b) => a - b);
          return Object.fromEntries(
            [
              ["p50", 0.5],
              ["p95", 0.95],
              ["p99", 0.99],
            ].map(([name, q]) => [
              name,
              +arr[Math.ceil(q * arr.length) - 1].toFixed(2),
            ]),
          );
        };
        const interval = samples.slice(1).map((v, i) => v - samples[i]);
        return {
          available: true,
          renderer,
          initialReadyMs: +initialReadyMs.toFixed(1),
          intervalMs: stats(interval),
          submitMs: stats(submits),
          frames: interval.length,
          triangles: geometry.index.count / 3,
          buildings: geometry.userData.buildings,
          vertexBytes: Object.values(geometry.attributes).reduce(
            (s, a) => s + a.array.byteLength,
            0,
          ),
          indexBytes: geometry.index.array.byteLength,
          timestampQueryAvailable: gpu
            ? adapter.features.has("timestamp-query")
            : !!gl.getExtension("EXT_disjoint_timer_query_webgl2"),
        };
      },
      { backend, inputs },
    );
    if (sample.available && !measurements.some((s) => s.backend === backend))
      await page.screenshot({
        path: join(out, "skyline-" + backend + ".jpg"),
        type: "jpeg",
        quality: 86,
      });
    measurements.push({ backend, ...sample, errors });
    await ctx.close();
    console.log(backend, JSON.stringify(sample));
  }
  await writeFile(
    join(out, "backend-probe.json"),
    JSON.stringify(
      {
        browser: browser.version(),
        tile: basename(source),
        center,
        measurements,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await browser.close();
}
