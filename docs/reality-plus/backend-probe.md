# WebGPU feasibility on the Ann Arbor skyline

The QA fixture ran the application’s actual `skylineGeometry` compiler over tile `4-3`. Each backend received the same 213 real footprint records, indexed position/normal/color data, vertex colors, Lambert material, sun, camera and 640 × 480 canvas. The fixture used a flat local datum to isolate the backends. The mesh contained 3,809 triangles, 253,908 vertex attribute bytes and 22,854 index bytes. The browser loaded packaged Three.js modules entirely from local files. [Probe](backend-probe.mjs) · [Raw samples](reference/backend-probe.json)

| API / pass | Renderer creation to completed first draw | Frame interval p50 / p95 / p99 | JS draw submission p50 / p95 / p99 |
| --- | ---: | ---: | ---: |
| WebGL2, first | 71.6 ms | 16.7 / 17.4 / 17.5 ms | 0.2 / 0.3 / 0.3 ms |
| WebGPU, first | 200.3 ms | 16.7 / 17.2 / 17.4 ms | 0.3 / 0.6 / 1.0 ms |
| WebGPU, repeat | 15.7 ms | 16.7 / 17.4 / 17.6 ms | 0.3 / 0.4 / 0.5 ms |
| WebGL2, repeat | 14.2 ms | 16.7 / 16.9 / 17.2 ms | 0.1 / 0.2 / 0.3 ms |

Chromium 159.0.8154.6 reported Apple M5 Pro ANGLE Metal for WebGL2 and a native Metal 3 WebGPU adapter. Both exposed GPU timestamp queries. The fixture collected wall-clock intervals between actual submissions and JavaScript submission durations. Dedicated GPU timer queries and total VRAM were outside this sample. The ordered A/B/B/A passes used fresh page contexts, 25 warmup frames, then 124 frame intervals per pass at display cadence. An independent endurance browser was running on the machine.

The screenshots show matching footprint layout, shading and color. Mean absolute differences between the encoded JPEGs were 0.019 red, 0.016 green and 0.022 blue on the 0–255 scale. [WebGL2 output](reference/skyline-webgl2.jpg) · [WebGPU output](reference/skyline-webgpu.jpg)

The application can keep its existing WebGL2 renderer for this release. This one-draw mesh was display-limited on both backends, and WebGPU consumed more JavaScript submission time on this device. A decision about compute-driven splats, material migration, or higher-density scenes would require separate representative workloads and devices. The fixture establishes feature support and geometry parity for this machine only.

## Release verification configuration

The committed GitHub Actions workflow installs desktop Chromium on Ubuntu and executes lint, type checking, production build and `npm run test:e2e`. The platform Playwright config starts a fresh production server on loopback port 3001, rejects reuse of an existing server, configures headless Desktop Chrome emulation and prevents the report from opening a browser. Failure traces and screenshots are enabled. There is no external staging target, Vercel deployment, explicit hardware-GPU assertion, Safari test or Firefox test in that workflow. The separately supplied QA scripts accept a loopback candidate URL and explicitly select Metal for the measured comparison on this Mac. [CI workflow](../../.github/workflows/ci.yml) · [Playwright configuration](../../apps/web/playwright.config.ts)
