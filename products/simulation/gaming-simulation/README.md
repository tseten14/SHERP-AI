# Gaming Simulation

Gaming Simulation is an offline, single-player driving game for one prepared Apple Silicon Mac. The in-page player and separate window both use local Godot 4.8, Forward+ on Metal and Jolt physics. The [city installation](docs/full-city.md) covers the Ann Arbor municipal boundary and retains the downtown pilot’s detailed interior blocks.

[Munger–Hadley benchmark](docs/munger-benchmark.md) · [Munger block](docs/munger-block.md) · [Building and tree detail](docs/streets.md) · [Project Photorealism](docs/photorealism.md) · [Driving, traffic and controls](docs/free-roam.md) · [GIS and art pipeline](docs/ann-arbor.md) · [Visual and performance audit](docs/gameplay-quality.md) · [Tool matrix](docs/tool-matrix.md) · [Licenses](docs/license-manifest.md) · [Release checks and rollback](docs/release.md)

## Play on this Mac

Start SherpAI from the repository root with `npm run dev` and open its printed localhost address. Sign in locally and select **Gaming Simulation** immediately below **Driving Simulation**. Choose **Ann Arbor Free Roam → Play here** to drive in the tab. **Launch Game** opens a separate window and also supports the fly-through and physics track. Keep graphics on **Automatic** for adaptive Cinematic quality on Apple Silicon.

If the page says **Installed on this Mac**, the game is ready. **Download Game** saves an optional private offline copy. For a first installation from that ZIP, extract it and run **Install in SherpAI.command** once. Restart local SherpAI. The installer verifies the package and copies the runtime under `profiles/downloaded` without replacing another installation. **Play Ann Arbor.command** runs the extracted game directly.

In Free Roam, drive with WASD or the arrow keys. C changes camera, R recovers the car, F11 toggles fullscreen and Esc opens the pause menu. Choose **Exit to SherpAI** to close the game. Selecting a new vehicle or graphics quality in the launcher overrides those saved choices at launch. The game also saves camera, weather, density, controls and audio preferences locally.

WASD and Q/E move the city camera, the arrow keys look around and Tab jumps to the next street. On the test track, the arrow keys drive and steer and V switches cameras. Esc closes either world.

The full local server mounts the launcher at the same origin. If the website is already running with standalone Next.js, start its companion process from the repository root and return to the website.

```sh
npm run dev -- --game-only --port 3267
```

The page serves original concept artwork as pre-encoded local WebPs in three widths. Downtown, nighttime, rain, cockpit, campus and aerial scenes were generated for this page. The gameplay gallery includes the test track and, when the owner has installed all three city WebPs in the local gallery folder, real Ann Arbor and Free Roam captures. The image URLs use the same authenticated site session as the page.

[Ann Arbor world, production steps and verification](docs/ann-arbor.md)

## Reproduce the fixture

Use macOS on Apple Silicon with the Godot 4.8 standard build. The installed copy is in the tools folder below. On another Mac, install the official Godot build and set SHERPAI_GODOT to its executable. Run the commands below from products/simulation/gaming-simulation. The native runtime requires locally prepared scenes and audio. Node development packages are for the comparison and tool tests.

```sh
python3 scripts/prepare.py
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/offline.py
npm ci
npm test
npx playwright install chromium --only-shell
npm run benchmark
node benchmarks/particles.mjs
```

The offline acceptance test checks that external IP access returns a permission error, starts the actual SherpAI server on loopback, follows the local launch workflow, checks the origin guard and duplicate launch, then validates native geometry, road texture, Jolt ground contact, a moving traffic vehicle, animated pedestrian, audio playback and chunk turnover. Asset preparation and comparison-runtime downloads happen separately. The native test requires a macOS graphical session. Engine playback state verifies the audio path. Speaker output and end-to-end input latency require separate observation.

## Synthetic track storage and architecture

The default data root is `~/Library/Application Support/SherpAI/Gaming Simulation`. SHERPAI_GAME_DATA overrides it with an absolute path. The tools directory contains Godot. The fixture-v1 directory contains the locally packed track and WAV. The art directory holds Blender projects, GLBs, textures and renders. Models, model-tests, sources and envs hold development-only files. The project never reads model weights while driving.

```mermaid
flowchart LR
  Author[Blender and offline model tools] --> Art[Local authored assets]
  GIS[Ann Arbor GIS preparation] --> Pack[Chunk builder]
  Art --> Pack
  Pack --> SSD[Local SSD scenes and media]
  Page[SherpAI localhost] --> Launch[Same-origin launch handler]
  Launch --> Engine[Godot Forward+ Metal]
  SSD --> Stream[Threaded chunk loader]
  Stream --> Engine
  Engine --> Jolt[Jolt vehicle collisions]
  Engine --> Actors[Traffic and animated pedestrians]
  Engine --> AV[Lighting, materials, audio and camera]
```

The local catalog records EPSG:32617 bounds, centers, file sizes and SSD filenames for the synthetic 64 × 32 m chunks. Progression along negative Z selects a strip index. The loader requests the current chunk, immediate neighbors and one extra chunk in the travel direction. It polls asynchronous reads, discards stale completions, caps outstanding requests at four and releases nodes outside the active window. ResourceLoader reuses live cached resources. A chassis waits for its local collision chunk. Each packed scene owns its terrain, road, collider, building shells and facade instances. Distant buildings retain their shell as window instances drop out at 72 m. The road uses a mipmapped block-compressed procedural texture. Instanced street poles share a mesh with 12-sided and 4-sided index buffers for distance-based LOD. General mesh simplification is separately tested with meshoptimizer.

The original track uses a local strip grid and scripted actors. The city uses a separate two-dimensional streamer, terrain-aligned lanes, wheel suspension, skinned pedestrians and a seven-track audio mix. See the release guide for the current active pack and its limits.

The active catalog, audio and twelve packed scenes total 368,348 bytes and the Godot bundle 127 MiB. City storage must be estimated from a representative licensed pilot tile before geographic downloads. Multiply measured raw, intermediate and packed bytes per square kilometre by coverage, add shared assets, model caches and staging space. For example, 10 km² at 0.5 GiB of packed assets per km² plus 2 GiB shared would require 7 GiB packed, before raw imagery and build intermediates. These are illustrative assumptions.

## Runtime decision

| Candidate | Evidence on this Mac | Decision |
| --- | --- | --- |
| Godot 4.8 native | Actual Apple M5 Pro Metal device, Forward+, Jolt ground contact, threaded SSD assets, native audio and repeatable loopback launch. Terrain3D also rendered natively. | Primary runtime. Author in Blender and stream native packed scenes. |
| Wicked Engine native | Prebuilt arm64 editor 0.72.159 ran on Metal with 11 vehicle-fixture objects at 1280 × 720. Across 120 frames its reported median was 8.289 ms and p95 was 9.098 ms. Full Xcode is absent for custom native builds. | Technically viable. A custom integration, platform build and navigation/content tooling would add work. Revisit if Godot misses the measured visual or performance targets. |
| Dedicated browser runtime | Three.js rendered the block with WebGL, plus separate WASM physics/navigation and particle probes. Headless Chromium used SwiftShader and returned no WebGPU adapter. | Keep the working comparison harness. No hardware WebGPU result or equivalent scene comparison establishes a native/browser speed ratio. |
| Godot web export | Requires WebAssembly and WebGL 2 with the Compatibility renderer. Threaded exports add isolation/header constraints. | Native Forward+ better fits the personal Mac workflow. |
| Hybrid production | Blender MCP exported and reimported GLB. Poly Haven PBR import, Material Maker export, native terrain, voxel and animation tooling passed separate probes. | Use offline authoring with one native runtime. |

Use docs/native-result.json and docs/render-result.json for measured frame intervals, sample counts, renderer and viewport context. Native interactive fixture and software-rendered browser benchmark differ in workload, synchronization and renderer. Neither measures maximum city capacity.

## Security and licenses

The local server binds only to a loopback host, checks the Host header, restricts launches to a same-origin POST and spawns a fixed executable and project without a shell or request-supplied arguments. A duplicate request reuses the running process. Native gameplay reads local assets. The gameplay child receives a limited environment. Keep model code, optional third-party converters and Blender's code-executing MCP add-on in the authoring environment. Use the add-on on loopback and only on disposable fixtures for smoke tests.

Source and release metadata are in docs/tools.json. Keep source notices and third-party credits with redistributed code. Poly Haven fixtures use CC0. Blender MCP is GPL-3.0 and runs as a separate authoring tool. Record provenance and rights for geographic imagery and captured objects before packing city assets. Model checkpoint licenses are distinct from software and input-image licenses.

[Wicked Engine](https://github.com/turanszkij/WickedEngine) · [Godot web export](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) · [Blender MCP](https://github.com/ahujasid/mcp-for-blender) · [Poly Haven licensing](https://polyhaven.com/license)

[Machine and repository audit](docs/baseline.md) · [Tool matrix and smoke tests](docs/tool-matrix.md) · [Model evaluation](docs/model-evaluation.md) · [Pinned model files](docs/model-assets.json)

## Ann Arbor Free Roam

Select **Ann Arbor Free Roam** on the local Gaming Simulation page and choose **Play here** or **Launch Game**. The independent game-only launcher also offers **Drive Ann Arbor · Free Roam**. See the controls and preparation guide, or compare gameplay captures, frame timings and known issues. [Free Roam](docs/free-roam.md) · [Gameplay quality audit](docs/gameplay-quality.md)
