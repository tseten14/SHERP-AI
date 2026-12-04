# Driving Simulation Blender asset and renderer overhaul

The visible changes are finer asphalt aggregate without the repeated seal line, quieter sidewalk joints, lawn color variation, and six authored street objects at existing mapped locations. Blender also supplied new paint and lens values for the detailed sedan. The simulation still uses Three.js WebGL2, the geospatial worker, and the same route, vehicle, collision and elevation inputs. The [pre-change assessment](assessment.md) records the baseline defects and which parts of the renderer own them.

![Six matched views from the original and updated Driving Simulation](matched-views.jpg)

## Blender assets

![Blender preview of the six street objects with asphalt and concrete swatches](studio-preview.jpg)

| Object                | Triangles |   GLB bytes |
| --------------------- | --------: | ----------: |
| Bench                 |       612 |      30,640 |
| Cast fire hydrant     |       648 |      23,420 |
| Post-top street lamp  |       388 |      15,316 |
| Parking meter         |       216 |      12,380 |
| Open-top waste basket |       292 |      13,344 |
| Iron manhole          |       268 |      12,284 |
| **Total**             | **2,424** | **107,384** |

Each GLB has two material primitives, indexed triangles, normals and embedded data. Objects share material slots within each model. The renderer loads only models needed near the camera, shares their geometry and materials across instances, and swaps to the existing procedural representation when a cell leaves the detail budget. Balanced allows up to 12 detail primitives and 24,000 detail triangles per frame, with a 105 m entry radius and a 12 m exit buffer. The economical path uses five primitives, 9,000 triangles and a 56 m entry radius. The assembler adds at most one detailed batch per update. A failed model load keeps the mapped procedural object visible. The runtime switch is `NEXT_PUBLIC_REALWORLD_GENERATED_ASSETS`; set it to `0` before building to use procedural furniture. Asphalt and ground maps have independent legacy-file fallbacks.

The four 512 × 512 WebP maps use sRGB asphalt color, a linear +Y tangent-space normal and a linear roughness layer. The ground map packs grass, mineral concrete and gravel grain in R, G and B. The shader mixes two rotated asphalt samples at the 2.8 m source scale, with the existing mapped wheel tracks and wet/snow response. Asphalt and terrain details share the rendering window's local tangent frame so camera movement does not slide the textures. Concrete uses the existing `GroundFinish` shader with lower slab contrast. The manhole cover samples the rendered pavement triangle at its mapped point, then aligns the lid to the same plane in both representations. Façades vary glazing across bays and keep the survey and imagery layers. Daylight changes one hemisphere-light term. The sedan changes only the roughness and metallic values of its existing body and lens materials. The graphics recovery fix detaches the street object's nested group before clearing the landscape, so context restore can rebuild both safely.

## Author and publish an asset

1. Start Blender 4.5.17 LTS in a disposable scene. Use the bundled Blender add-on from `mcp-for-blender==2.4.1` and configure its connection to bind `127.0.0.1:9876`. Install the MCP server in an isolated Python environment, then configure an MCP client to launch that environment's `mcp-for-blender` executable over stdio with `BLENDER_HOST=127.0.0.1`, `BLENDER_PORT=9876` and `DISABLE_TELEMETRY=1`. Leave optional provider integrations off for the local workflow. Confirm the scene and connection with `get_scene_info`. The MCP add-on can run Python inside Blender, so connect it to a working copy and keep its listener on loopback. [Blender 4.5 LTS](https://www.blender.org/releases/4-5/) · [MCP for Blender](https://github.com/ahujasid/mcp-for-blender)
2. Use [the street generator](../../apps/web/scripts/blender/build_street_studio.py) as the authoring source. For an MCP run, call `execute_blender_code` in a disposable scene and run the script with `runpy.run_path(..., run_name="__main__")`, using a temporary `sys.argv` containing `--`, `--output`, the absolute staging directory, and `--preview`. The source clears the scene, builds the library, exports the GLBs and packs an editable `.blend` when asked for the preview. Inspect grounding, silhouette, normals and materials at both eye height and overhead. [Blender glTF exporter](https://docs.blender.org/manual/en/4.5/addons/import_export/scene_gltf2.html)
3. Author at one Blender unit per meter, bottom-center at the origin, Z up and front along −Y. The exporter maps axes to glTF Y up and +Z forward. At runtime, the existing WGS84 tangent frame produces local `x,z`, `yAt(x,z)` supplies the surface height, and the existing bearing controls the instance yaw. The instancer reanchors at the bottom and fits metre-scale dimensions from the catalog. Use a slot already emitted by the inventory or add a supported input from a verified source. This preserves the mapped object's location while letting the shape vary.
4. Apply transforms, consolidate material slots and use the Principled BSDF metallic/roughness inputs. Keep the editable source UVs. The current props use solid materials, so the exporter omits unused UV buffers. A future textured prop needs UV export and embedded, supported images. Budget each published model to at most 800 triangles, two primitives and 96 KiB. Bake procedural materials into texture maps when the browser needs them. Compare the result at native scale, in the browser and in Blender, before refreshing the catalog.

For a repeatable command-line export from the repository root, use Blender and `cwebp` 1.6.0. The following commands write only to a staging directory until the package has been reviewed.

```sh
export STREET_STAGE="$(mktemp -d)"
blender --background --factory-startup --python-exit-code 1 \
  --python apps/web/scripts/blender/build_street_studio.py \
  -- --output "$STREET_STAGE/raw" --preview
node apps/web/scripts/blender/publish-street-studio.mjs \
  "$STREET_STAGE/raw" "$STREET_STAGE/package"
blender --background --factory-startup --python-exit-code 1 \
  --python apps/web/scripts/blender/calibrate_sedan.py \
  -- --output "$STREET_STAGE/package" --preview
```

Review the staged hashes and budgets. Copy the six referenced GLBs, four maps, manifest and sedan finish into `apps/web/public/realworld/studio/`. Remove only previous generated files no longer referenced by the manifest. Keep the editable scene and raw images in staging. The publisher validates GLB headers, embedded data, metallic/roughness materials, indexed triangles, normals, bottom origin, dimensions and per-slot cost. Two clean exports using the pinned Blender and WebP versions produced byte-identical packages.

## Runtime measurements

Runs used the same local archive and signed-in fixtures on an M5 Pro with 24 GB unified memory, headless Playwright Chromium with ANGLE Metal, Balanced, 1440 × 900, clear weather and the 14:00 scene setting. The six stationary pairs use the same positions, orientations and projection matrices. The South State Street trace used normal route playback at 1× for three seconds and 4× for 3.7 seconds. The two end samples were about one metre apart. These timing runs used disabled simulated traffic and local data only. The comparison is with `a165cd2`.

| Metric                                           | Thompson Chase before | Thompson Chase after | South State playback before | South State playback after |
| ------------------------------------------------ | --------------------: | -------------------: | --------------------------: | -------------------------: |
| Average FPS                                      |                  60.0 |                 60.0 |                        60.0 |                       60.0 |
| Lowest one-frame equivalent FPS                  |                  57.5 |                 55.9 |                        53.2 |                       43.9 |
| Frame interval p95 / p99, ms                     |           17.3 / 17.3 |          17.3 / 17.4 |                 18.0 / 18.4 |                17.5 / 17.9 |
| Median main scene draws                          |                   124 |                  124 |                         199 |                        205 |
| Median drawn triangles                           |               137,217 |              137,629 |                     198,280 |                    198,432 |
| Median CPU time inside the scene render call, ms |                   1.4 |                  1.3 |                         0.7 |                        1.0 |
| Median measured GPU scene time, ms               |                  1.61 |                 2.44 |                        2.67 |                       2.65 |
| End-of-sample JS heap, MiB                       |                  94.5 |                 87.2 |                        88.5 |                       99.5 |
| End-of-sample Three.js textures                  |                    26 |                   26 |                          26 |                         35 |

All six stationary views averaged 60.0 FPS. The route added six median draws and about 0.3 ms of CPU render-call time. Its p95 and p99 intervals improved by about 0.5 ms, and its worst single frame slowed by about 4 ms. Ready time was 2.00 → 1.65 s for the visual run and 1.47 → 1.39 s for the separate playback run. The four new surface files are 418 KiB combined, down from 496 KiB. The uncompressed RGBA8 estimate for their pixel storage with mipmaps falls from about 8.7 MiB to 5.3 MiB. The playback run ended with more texture handles and a larger sampled JS heap. Process utilization, GPU allocation and long-run memory behavior need longer, separate profiling. Network measurements are local resource durations and include queueing. The source [capture script](capture.mjs) and [measurements](metrics.json) record each sampled view and resource timings.

To reproduce, build the baseline and candidate separately. Start each production server on loopback with a synthetic test account supplied through `SHERPAI_GATE_USER`, `SHERPAI_GATE_PASSWORD`, `SHERPAI_GATE_SECRET` and a scratch `SHERPAI_ACCOUNTS_DB`. Run the capture script from the candidate tree for each server. The `before` run writes camera poses for the matching `after` run. Run before and after again with `ONLY=thompson-drive` for the playback trace.

```sh
node docs/realworld-blender/capture.mjs before http://127.0.0.1:3065 /tmp/street-capture
node docs/realworld-blender/capture.mjs after http://127.0.0.1:3068 /tmp/street-capture
ONLY=thompson-drive node docs/realworld-blender/capture.mjs before http://127.0.0.1:3065 /tmp/street-motion
ONLY=thompson-drive node docs/realworld-blender/capture.mjs after http://127.0.0.1:3068 /tmp/street-motion
```

## Verification and remaining coverage

The new tests verify on-disk asset hashes, GLB geometry and PBR metadata, WebP dimensions, pavement contact on a sloped road, ground alignment and hysteresis through an LOD round trip, real browser loads, and procedural and legacy texture fallback after forced failures. The two browser asset cases use a mapped bench and road fixture with local assets, reducing scene startup work in software-rendered Chromium. The existing suite exercises road alignment, pavement draping, spatial origin shifts, vehicle controls and route turns, traffic following, collision, bridge constraints and graphics context recovery. The matching runtime screenshots use the full local archive. The asset previews were rendered in Blender and inspected separately.

The production build and typecheck passed. Lint reported 21 existing warnings and zero errors. The standard local Playwright run passed 163 cases. The two asset browser cases also passed locally with SwiftShader software rendering. The one case that requires a mounted CV Scan Satellite frontend passed separately using a loopback gateway and synthetic imagery and inference fixtures. The local baseline run reproduced a Driving Simulation context recovery crash and three stale test expectations. All four cases passed in the final local run. The npm runtime advisory check reported zero vulnerabilities. The change adds no application dependencies.

The project uses illustrative material variation for locations with generic mapped buildings, sidewalks and vegetation. The verified fidelity is the existing archive's registration plus the new detail visible in the sampled Ann Arbor views. Street markings, shoulders, driveways, rooftop detail and species coverage remain limited by the source inventory and existing geometry. There are two furniture representations with hysteresis. Their geometric swap can still be visible. The measurements cover clear daytime and a short straight route with a fixed fixture. They do not establish GPU memory headroom, performance in live heavy traffic, or stability over long sessions. Useful follow-up work includes visual checks on long turning routes and night/rain scenes, sustained memory sampling, and better source coverage for lane markings and façade details.

## Files

- Runtime shaders, texture fallback, asset validation, placement and recovery in [`apps/web/src/features/realworld`](../../apps/web/src/features/realworld).
- Blender source and publishing scripts in [`apps/web/scripts/blender`](../../apps/web/scripts/blender).
- Browser-ready assets in [`apps/web/public/realworld/studio`](../../apps/web/public/realworld/studio).
- Regression cases in [`apps/web/tests`](../../apps/web/tests) and evidence in this directory.
