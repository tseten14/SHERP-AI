# Machine and SherpAI baseline, 15 December 2026

The baseline was clean main at 0bdf29c776e40990828ae9fde474e1f3be557142. Driving, mapping, release and frontend worktrees already existed. Work proceeded on feat/gaming-simulation in the main checkout. The original build generated a next-env.d.ts change to production type paths. It was removed after verification.

| Inspection | Observed |
| --- | --- |
| Host | MacBook Pro Mac17,9, macOS 26.7.3 build 25G342, arm64, Apple M5 Pro, 15 CPU cores and 16 GPU cores |
| Memory and disk | 24 GB unified, memory_pressure reported 43% system-wide free at inspection, 538 GiB available before installations. These are snapshots. |
| Native graphics | Godot 4.8 identified Metal 4.0 Apple9, Forward+. Material Maker 1.8 reported Vulkan 1.2.334 on the Apple GPU. No standalone vulkaninfo or CUDA toolkit on PATH. |
| AI compute | Three existing Python 3.11 environments returned PyTorch 2.11.0 MPS available. MPS scaled dot-product attention completed in FP32, FP16 and BF16. CUDA unavailable. Metal reported a recommended working set of 19,069,665,280 bytes, shared with the rest of the system. |
| Browser graphics | Playwright Chromium headless created a WebGL2 context with ANGLE/SwiftShader. WebGPU requestAdapter returned null in this context. Hardware browser capabilities remain unmeasured. |
| Toolchain before setup | Python 3.14.3 plus 3.11 virtual environments, uv and uvx 0.12.7, Node 26.0.0, npm 11.12.1, pnpm CLI 11.25.0, Git 2.54.0, CMake 4.5.1, Apple Clang 21. No global Ninja, Rust/Cargo, Docker, Yarn, Blender or Godot on PATH. Xcode Command Line Tools present, full Xcode absent. |
| Existing Python environments | Data pipeline DA3, Florence2 and TripoSR, GeoData Engine, A2 footprints and model environment, CV scan satellite and ThermalPredict AI. New model environments are isolated. |
| SherpAI | Next.js 16 and React 19 under apps/web, shared packages, Next API routes, Postgres and companion services. The local Node server multiplexes tools over localhost and Unix sockets. GitHub Actions runs lint, unit tests, production builds and Playwright. Hosted service infrastructure is separate. |
| Package conventions | Repository declares pnpm 10.34.5, npm workspaces and root package-lock.json. Companions have individual npm or Bun lockfiles. Gaming Simulation follows the isolated products convention and has its own npm lockfile. |
| Baseline build | npm run build passed, compiled in 952 ms, generated 46 static pages in 353 ms. The build route inventory is in baseline-routes.txt. |
| Unit tests | CI command node --test apps/web/src/lib/*.test.mjs scripts/*.test.mjs passed all 29 before and after integration. An initial restricted-sandbox attempt was denied socket creation. |
| Existing browser suite | The baseline and post-change runs each had 327 passes, 11 skips and four matching failures. Ground-view viewport test expected a companion link. Three companion-workspace cases failed on directory ordering, the phone workspace and preserved map history. These failures preceded changes to the local launcher. |
| Functional validation | Independent production build passed after integration. Five module tests passed. Native offline acceptance passed. See native-result.json, render-result.json and tools.json. |

Codex MCP inventory is recorded in mcp-inventory.json. Only the blender entry was added. Command paths, environment values and credentials are excluded. The original distribution included codex_app, computer-use, cua_repl, node_repl and vercel.

## Phase 2 readiness

The native synthetic track and offline asset pipeline passed their functional gates. Use the final native-result.json for timings. The fresh rendering check caught a Godot headless-preparation issue that serialized zero transforms for facade instances. Preparation now uses Metal, and the acceptance test inspects a nonzero transform in the reloaded scene. Frame capture confirmed that windows, posts and lane markings appear. The engine sometimes reported two outstanding ObjectDB instances during process shutdown in early runs. No growing city-scale memory measurement has been established.

Wicked's prebuilt native editor also rendered its independent upstream vehicle test. Full Xcode would be needed to exercise a source build. UniRig remains a CUDA-dependent offline candidate. Its weights were left on the upstream service. Blender skin deformation is available locally. The four pre-existing browser failures remain in their owning features. No gameplay regression was newly observed in the final suite.

The stop gate is the user's runtime approval. Full-city datasets, geographic pilot selection, traffic network generation, pedestrian navigation integration, texture budgets, realistic vehicle dynamics and a sustained high-fidelity benchmark belong to the next phase.

A second setup from an empty data directory regenerated all twelve catalogued chunks and the audio loop, then passed the same external-network-denied test through the real launcher. It loaded six chunks, peaked at four resident, and recorded 8.298 ms median and 8.985 ms p95 across 786 frames. The primary data-root run recorded 6.963 ms median and 7.941 ms p95 across 955 frames. These measurements cover the 800 × 450 synthetic fixture. Lint, TypeScript, frozen npm reinstall, unit tests and repository skill validation passed.
