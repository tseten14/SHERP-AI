# Reality+ visual validation

The baseline is the production build from commit `f956c56570881835374ae1e779ff3805d631c48f`. It ran from a separate loopback server with a frozen copy of its compiled assets, geographic archive and dependencies. The final candidate used production build `CrDs2QxO42Kv_oGJkq89H`, which incorporates the corrected raster affine coordinate conversion. Both were exercised in headless Chromium on macOS. The final Drive selector exposed all 14 calibrated classes, including the rigid box truck. [Measured release build IDs and performance](render-measurements.md)

## What the paired views show

| Location | Result visible in the renders |
| --- | --- |
| Downtown Main Street | The player sedan has a modeled body, rear window, light assemblies and tires. The street retains its source alignment. Long rows of buildings still share repeated brick and window patterns. |
| Main Street storefront | The mapped name “Vault of Midnight” appears on the associated building. This tests a readable in-world label. The plaque design and facade are illustrative. |
| Central campus | The matched pedestrian-height view reveals the tree canopy, pedestrians and paths across the Diag. Camera matrices match despite removal of the public Walk control. The separate campus landmark pairs show differences at the Angell Hall portico and Burton Tower. [Landmark imagery and source notes](geography.md) |
| Residential street | The retained road, verge and tree positions agree in both captures. Full-resolution natural chase shots also show the player at each version’s selected driving start. [Baseline chase](scenes/before/residential-live-chase.jpg) · [Final chase](scenes/after/residential-live-chase.jpg) · [Final eye height adjusted for the revised ground](scenes/after/residential-ground-relative.jpg) |
| Highway and Briarwood parking | The sampled highway remains sparse away from the road. The wide parking view has few markings and little street furniture. These areas still look like mapped geometry. |
| Fuller Road bridge | The low oblique shows the old road dipping into the terrain. The candidate’s elevated road follows the historical surveyed deck, with moving traffic on top. The legacy sidewalk/adjacent surfaces still appear much lower. River detail and parapets remain limited. |
| Campus aerial | Additional distant footprint buildings provide a stronger skyline and a continuous urban context beyond the high-detail campus. The transition between ground imagery and coarser distant structures is still visible. |
| Rain and night | The altered vehicle silhouette, lights and roadway reflections can be compared at the same location and hour. The rain makes the road highly reflective, and the dark facade bands have limited detail. |

[Street comparison sheet](scenes/street-comparison.jpg) · [Highway, bridge and parking comparison sheet](scenes/transport-comparison.jpg) · [Aerial, rain and night comparison sheet](scenes/light-comparison.jpg)

## Comparison controls

The sampler opened the normal Real World Simulation route, used geographic search and set the public mode, lighting time, weather and quality controls. It captured the canvas drawing buffer directly after a real Three.js main draw. Each paired view uses the same local metric eye, quaternion and projection matrix at the same scene center, with the inspector collapsed. This fixes the field of view and aspect ratio as well as position. Native images preserve each build’s adaptive framebuffer size; the measurements list any differences. Labels tied to real camera states, including simulated traffic, can change over time.

The camera hook applies before the engine performs CPU vegetation culling, lighting and reflections. A renderer-only camera override used during harness development omitted visible tree instances when the live chase camera pointed elsewhere. The corrected capture includes all culling passes. The residential ground-relative frame adjusts the final eye vertically by the measured change in terrain directly underneath the frozen eye. Native chase views preserve the live camera and the simulation’s selected start. The original campus used Walk and the newer campus used Overview before imposing the identical saved lens and view. [Camera records](scenes/camera-poses.json) · [Sampler](qa-scenes.mjs)

Map data © OpenStreetMap contributors. Aerial imagery is historical USDA NAIP and elevation uses USGS 3DEP or attributed Terrain Tiles according to coverage. Local street tree data comes from the City of Ann Arbor. Photographic portions of the rendered Angell Hall and Burton Tower facades adapt photographs by w_lemay through projective rectification, masking and atlas packing, used under CC BY-SA 2.0. [Photographic attribution and originals](../../apps/web/public/realworld/capture/campus-facades-license.txt) · [OSM attribution](https://www.openstreetmap.org/copyright)

Both versions used the normal geographic data path. The saved evidence contains snapshots of simulated traffic and people. It does not provide live traffic, facade, tree or vehicle observations.

## Recording and browser checks

The drive and drone clips use the active simulation canvas and ordinary keyboard input from the same downtown search coordinate. Each WebM is a roughly seven-second VP9 clip captured at a requested 24 Hz. The operator held W for three seconds, released it, then pressed the mode-specific Space control near the end. The recordings use each build’s live camera. The final drive moved 32 m and the final drone moved 38 m. Each recording decoded 167 frames. On the baseline the same inputs moved the vehicle 32 m and the drone 40 m. [Baseline drive](scenes/before/drive.webm) · [Final drive](scenes/after/drive.webm) · [Baseline flight](scenes/before/drone.webm) · [Final flight](scenes/after/drone.webm) · [Movement evidence](scenes/recordings.json)

Desktop headless WebKit and touchscreen Chromium emulation each exercised Reality+ Drive, Low Drone and Balanced Overview. The probe verifies that all three transitions use the same canvas DOM object, checks for horizontal page overflow, and records context loss and shader/page errors. WebKit 27.2 and Chromium 159.0.8154.6 both completed the transitions with zero reported context losses, shader errors or page exceptions. The 390 CSS-pixel-wide touch viewport selected Balanced and had no horizontal overflow. Physical mobile hardware performance requires device testing. [Compatibility results](compatibility.json) · [Test script](compatibility.mjs)

## Reproduction

Start the corresponding local production build for each release, then run the baseline first to save its poses. Supply a unique output directory for a partial `SCENES` run. Headless tooling requires Playwright Chromium with WebGL 2, locally installed Three.js and project dependencies. This sampler selects ANGLE Metal on macOS. Pillow is used only to assemble the comparison sheets.

```sh
node docs/reality-plus/qa-scenes.mjs before http://127.0.0.1:3190 docs/reality-plus/scenes 'Reality View'
node docs/reality-plus/qa-scenes.mjs after http://127.0.0.1:3199 docs/reality-plus/scenes 'Reality+'
python3 docs/reality-plus/summarize.py
node docs/reality-plus/compatibility.mjs http://127.0.0.1:3199 docs/reality-plus/compatibility.json
node docs/reality-plus/record-motion.mjs http://127.0.0.1:3199 /tmp/reality-plus-drive.webm 'Reality+' Drive
```

The measured sample is one Mac and one release candidate. These views establish specific improvements and remaining gaps. They cannot establish citywide photorealism, production CDN performance or absolute GPU memory use.
