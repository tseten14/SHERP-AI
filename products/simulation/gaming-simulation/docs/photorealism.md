# Project Photorealism — Ann Arbor reference district

## Engineering audit at 993905e

The target is the personal Gaming Simulation in PR #7. Start SherpAI on loopback, open Gaming Simulation and choose Ann Arbor Free Roam. The launcher verifies the game catalog and hashes before spawning Godot. The browser hosts controls for launching the game. The native process owns keyboard input, simulation, sound and presentation. Driving Simulation's Three.js WebGL2 route planner, truck restrictions, World Simulation and website controls are independent systems.

The audit on the M5 Pro used the existing 12-view gallery, a 240-frame moving camera with native audio and the nine-case GPU profile in `native/free_roam/audit.gd`. See the local folder `profiles/photo-993905e` under the game data root. Keep these private. Main and Liberty provides a signal, crossings, trees, shops, the player and nearby agents. The campus, residential and aerial cameras reveal weaknesses outside that block. The camera script fixes inputs and weather. The live clock and agent state can produce small pose differences.

| System | What the baseline shows | Consequence for the reference district |
| --- | --- | --- |
| Road geometry | Projected WGS84 to UTM 17N, local east/up/south metres. Ten-metre mesh cuts, asphalt 170 mm above the terrain sampler. All 39,683 paint face centres tested within 3.998–4.003 mm of the asphalt. Fixed 6/7 m cuts at way ends leave gaps. The arrow camera shows a longitudinal dash touching the zebra. | Keep the shared surface projection and Jolt collision. Use connected motor geometry and mapped crossing widths to remove paint, independent of way and cell boundaries. Check the distant mesh after simplification. |
| Street finish | One repeated Poly Haven color and normal pair with fixed roughness. Rain sets one scalar on the first asphalt material found in a cell. Sidewalk aprons read as flat brown strips. | Bake derived tire paths, runoff and patch masks before play. Use linear data maps with mipmaps, sRGB albedo and independent specular response. |
| Buildings and trees | GIS extrusions with mixed estimated and LiDAR heights, photographed campus sections, five common shop styles, recurring upper bays, dark window rasters even at night. One repeated species with two mesh levels and crossed cards. | Tie reflective glass and relief to existing openings. Preserve credited landmarks. Use seeded crown variation and feather motion toward the trunk. |
| Lighting | Filmic Forward+ on Godot 4.8 Metal with SSAO, SSR and cascaded shadows. Flat color ambient, single tinted daylight sky, no localized moisture. Only 15 mapped street lamps among 651 furniture placements. Bright uniformly lit glazing in rain and dark blocks at night. | Separate sky radiance and visible atmosphere. Fill missing street furniture conservatively and label inferred objects. Bound active lamps and measure the additional passes. |
| Motion | Four wheel queries and a Jolt chassis at 60 Hz, lane graph and signal reservations, local Recast tiles, three skinned people with walk and idle clips. Lamp boxes share anchors across different body styles. | Keep all physics and controls. Separate running and brake light appearance. Existing stopped pedestrian, congestion and collision tests exercise the gameplay contract. |
| Streaming | 88 160 m cells in the selected local pack, nested near and far scenes, threaded resource reads with three outstanding jobs, 25 resident cells and two navigation jobs. Preferred direction is appended after all neighbors. String keys and the wanted set are rebuilt every frame. | Prioritize imminent boundaries, retain existing cells until the replacement is ready and bound scene creation per frame. Optimize based on measured submission and GPU frame tails. |

[Godot sky shaders](https://docs.godotengine.org/en/stable/tutorials/shaders/shader_reference/sky_shader.html) expose separate radiance and visible sky paths. [Forward+ environment features](https://docs.godotengine.org/en/stable/tutorials/3d/environment_and_post_processing.html) allow a scalable raster path on this machine. The [Three.js WebGPU renderer](https://threejs.org/manual/en/webgpurenderer) and [Babylon WebGPU support](https://doc.babylonjs.com/setup/support/webGPU) would require replacing the native scene, physics integration and current asset loader. No equivalent district benchmark demonstrates a gain. The browser comparison measured a different route and workload and cannot justify migration. No browser ray tracing, WebGPU capability or hardware ray tracing is assumed.

The playable extent remains the existing downtown and campus clip. Permission for reference photography, a bridge or tunnel test district, long-distance coordinate drift and survey-grade facade verification remain separate questions. Do not expand geographic coverage or release on the strength of this study alone.

## What changed

The scope is the existing 1.687 km² downtown and campus district. The [15-resource decision matrix](photorealism-research.md) distinguishes shipped components, authoring tools and experiments. The [portable measurements](photorealism-profile.json) contain timings and aggregate counts. Screenshots, videos, project files and source data stay private.

```mermaid
flowchart TD
  subgraph Build["Before play on the Mac"]
    I[Local OSM, DEM, NAIP and city trees] --> P[UTM 17N and 160 m cells]
    P --> M[Road masks, facade relief and prop exclusions]
    A[Original Blender meshes and licensed art] --> G[Weld, reorder, normals, tangents and locked LOD borders]
    M --> G
    G --> V[Embedded GLB and source verification]
    V --> B[Godot Metal pack and SHA-256 manifest]
    M --> R[Recast sidewalk tiles]
    R --> C[Versioned gameplay catalog]
    B --> C
  end
  subgraph Play["Loopback and offline runtime"]
    W[SherpAI Gaming Simulation] --> H[Origin, session and digest checks]
    C --> H
    H --> N[Native Godot Forward+ on Metal]
    N --> S[Predictive read queue and resident cells]
    S --> F[Material passes, instances and local lights]
    S --> J[Jolt, directed lanes and pedestrians]
    J --> X[Animation and local audio]
  end
```

### Roads and geography

* `worldbuild/markings.py` joins compatible directed road sections before cell clipping. Dividers come from lane counts and carriageway widths. A mapped three-lane shared turn pocket gets opposed pairs of solid and broken yellow stripes. Driveway breaks, crossing corridors and junction arms govern clearances. The first capture exposed a center dash entering a zebra crossing. The second pass corrected both the clearance and the shared pocket. Stationary comparisons include the arrow and adjacent curb.
* Surface and paint use the same road grade. Asphalt, divider, paint and crossing triangles retain their support geometry in the distant mesh. Other surfaces use border-locked simplification. Near curb meshes own collision. Asphalt texture axes are in projected metres and remain continuous across cell boundaries. Linear masks encode wheel wear, runoff edges and repairs. A seeded wrapping fracture texture, aggregate, normal maps, close-range iron covers, clearcoat and roughness respond to surface water. These are visual estimates. The game has no surveyed manhole database or fluid solver.
* Ground retains the registered USDA aerial image and roof UVs. Anisotropic mip sampling, local slope, color and distance introduce soil, grass and close aggregate detail. This pass adds no new aerial resolution. The 4 m elevation field and projected coordinates stay unchanged. The pilot uses an existing terrain surface with two mesh levels. It has no new mountain, river, interchange, motor-bridge or tunnel coverage. It retains sampled road lines to protect mapped lane position, grade and collision. No unsupported camber or wholesale spline replacement was applied.

### Street, light and movement

* Six window families mask arched, rectangular, curtain-wall and retail glazing against the existing rasters. The room atlas, lit fraction, roughness and mineral tint vary deterministically with the wall and window. Original signs, doors and campus photography remain. The near layer groups 41,956 relief elements in street sections with an 86 m visibility limit. Existing roof and footprint evidence controls the massing. Generic windows, room occupants and inferred finishes have no survey status.
* The street bake places 896 additional inferred props on eligible surfaces, including 300 planters, 249 lamps, 102 baskets, 102 meters, 81 hydrants and 62 benches. Spatial checks exclude road and building conflicts. Padded navigation inputs lose 1,023.498 m² across 60 tiles to clear props. That figure counts overlapping pads. Existing parked vehicle and cabinet collisions stay intact. Lamps track their serialized fixture anchors within 1 mm. Wind flexes canopy vertices with height and position. Two levels of instanced tree geometry cover 2,643 placements, followed by crossed cards. Species variety remains limited.
* The world uses a local HDR panorama. The sky pass separates sun glare from radiance and approximates ground bounce. Filmic tone mapping, a shadowed directional light, sky ambient, distance fog, masked window emission and a distance-sorted pool of street spots provide depth. Screen reflections can lose off-camera details. Ultra and Cinematic add screen-space indirect light. No path tracing, baked citywide GI or dynamic reflection probes are claimed.
* F cycles ten states. Night, Twilight and Night rain use the nearest fixtures with a 47–70 m fade. Rain, Light rain and Night rain drive spray and local audio. Snow adds settling color and airborne particles. Captures exposed snow particles lingering for the next preset, now hidden immediately on transition. Original Rain uses 0.74 grip. Other added states preserve the original dry dynamics. Snow has no accumulation history or seasonal tree model.
* The three vehicle bodies have independent lamp anchors, layered paint, running and brake light states and fitted exterior details. Cockpit pieces and instruments move with the existing controls. Four wheel contacts, 60 Hz suspension, transmission, traffic rights of way, signals and map controls are preserved. Pedestrian poses update every one, two or four physics ticks at distances below 24, 52 and 100 m. Beyond that the pose is suspended. Elapsed time carries forward for cadence. Paths, crossing decisions and colliders remain on the simulation clock.

### Local assets, storage and streaming

The [world build](ann-arbor.md) runs `prepare.py` under the prepared world environment. Its Python passes produce the surface and facade layers before mesh optimization and packing. The [asset registry](../worldbuild/asset_registry.py) binds prepared files to credited inputs, source-group license and confidence records, dimensions, hashes, material and image metadata, LODs and collision policy. The candidate registry covers 178 asset records plus the two detail layers. The reader checks local paths, length and type limits, buffer access, indices, finite coordinates, image payloads, texture bindings, transforms and matching cell metadata. Only the supported embedded GLB subset is accepted. The catalog pins 102 gameplay files to the exact city pack. The launcher verifies these digests before Free Roam.

[Model probes](model-evaluation.md) were retained. MapAnything's synthetic test cannot establish scale and facade detail here. The existing Blender-retopologized Mini Shape cabinet remains restricted to the private installation. UniRig weights were left undownloaded. Keep trusted local authoring scripts separate from the runtime. Use the original [source notices](license-manifest.md) and [tool inventory](tools.json). No new package installation, runtime AI, map request or third-party service was introduced. The game and host production npm audits reported zero known vulnerabilities for the checked dependency sets. This check does not cover every development tool, model or native binary.

* The pack keys textures by interpretation, dimensions, image format and bytes. Normal mip levels are renormalized. GPU-ready S3TC textures are shared by virtual resource path. The initial detail bake was 116,288,456 bytes. Lossless packing of 84 sparse and linear images cut it to 56,013,384 bytes, down 51.8% from that iteration and up 23.8% from PR #7's 45,259,328 bytes. All 84 saved payloads matched after reload. The remaining 135 textures kept their original bytes. A direct headless comparison between the expanded and compact gameplay bakes matched all 33,625 vertices and 33,953 polygons across 85 Recast tiles. The baseline contained 130 shared textures. The new city contains 219.
* Headless load times across all textures were 25.39 / 6.01 ms on PR #7, 33.89 / 14.06 ms on the expanded build and 46.90 / 46.02 ms on the compact build, first / second pass. The compact second-pass p95 was 591 µs per texture. The texture payload stays 81,320,304 bytes across both new builds. These are sequential, engine-cache-bypassed reads and decoding with unknown OS disk cache state. GPU upload time remains unmeasured.
* [KTX2 with Basis](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu) offers a portable interchange path. [Godot's importer](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_images.html) describes load-time transcoding. The single Mac target already accepts prepared GPU blocks. Keep KTX2 and optional glTF mesh compression for a measured interchange experiment. The shipped authoring workflow uses meshoptimizer welding, reordering, tangent creation and simplification, then compressed native scenes. The final source cells contain 338,453 triangles and their far meshes 301,121, an 11.0% reduction. Intermediate near/far GLBs occupy 192,169,748 and 185,383,800 bytes. These counts exclude native instanced detail.
* The streamer ranks a 5 × 5 window. It prioritizes the current cell and a speed-dependent forecast out to 1.48 cells. Motion, including reverse, outranks camera orbit. Rebuild only on cell, forecast or heading-sector changes. Keep three reads in flight, attach at most one resident scene per frame and retain an old LOD until replacement succeeds. Requests retry once. Tests cover the heading wrap at due west and sparse boundaries. Navigation keeps its separate two-job budget. No gameplay geometry generation or model inference is scheduled on the streaming path.

## Performance and repeatability

The native audit uses an Apple M5 Pro, macOS 26.7.3, Godot 4.8 Forward+ and a 1920 × 1080 viewport. Each ordinary case warms for two seconds and samples ten. Endurance warms for two seconds and runs for 135 more while switching vehicle, camera, graphic preset, weather and location every 24 seconds. All runs denied external IP access. The first eight cases use High. The top-level final preset reflects only the end of endurance. The first candidate profile recorded the then-current HEAD while edits were uncommitted. The repeat used `177a51a`. The two profiles precede lossless repackaging. The compact build has separate launch, cache, traversal and gameplay checks.

| Case | Mean FPS | Median FPS | 1% low | p95 / p99 ms | CPU render / GPU p95 ms | Chunk p95 ms |
| --- | ---: | ---: | ---: | --- | --- | ---: |
| Downtown, PR #7 | 120.01 | 116.17 | 99.35 | 9.76 / 10.07 | 1.08 / 6.21 | 10.14 |
| Downtown, first pass | 120.00 | 118.27 | 96.94 | 10.01 / 10.32 | 1.47 / 6.21 | 9.74 |
| Downtown, repeat | 120.02 | 119.75 | 106.21 | 9.19 / 9.42 | 0.57 / 6.19 | 10.58 |
| Fast streaming, PR #7 | 120.01 | 125.25 | 98.57 | 9.81 / 10.15 | 1.12 / 6.24 | 17.99 |
| Fast streaming, repeat | 120.00 | 116.97 | 94.56 | 10.05 / 10.58 | 1.16 / 6.21 | 34.29 |
| Endurance, PR #7 | 119.64 | 111.82 | 96.04 | 10.07 / 10.41 | 0.95 / 6.06 | 39.41 |
| Endurance, first pass | 108.86 | 132.64 | 91.99 | 10.47 / 10.87 | 1.16 / 6.23 | 91.84 |
| Endurance, repeat | 119.65 | 130.99 | 92.54 | 10.38 / 10.81 | 1.07 / 6.20 | 42.25 |

The audit measures application frame intervals. It forces draws when macOS suppresses presentation. Median FPS and 1% low are reciprocals of median and p99 frame intervals. Mean uses the entire sample period. Long-run quantiles use a seeded 4,096-frame reservoir. The repeat also counts every over-budget interval and tracks the maximum separately. No display-refresh, end-to-end latency, individual compiler timing or thermal claims follow from these results.

* The first endurance case took 150.60 wall seconds for 137 simulated seconds. A long pause coincided with the Ultra, night and campus change. The repeat took 137.28 seconds. All eight ordinary cases stayed within 16.67 ms on the repeat. Endurance had six slower intervals, four over 50 ms and a maximum of 212.03 ms at the 72-second switch. The test changes multiple factors at once and cannot attribute the first delay solely to shader compilation. Long continuous sessions and a cold Metal driver cache remain unverified.
* Median downtown submissions increased from 738 to 858 draws and from 2.46 to 2.71 million primitives including repeated passes. Engine static memory increased from 190.39 to 204.57 MB, texture memory from 257.72 to 309.59 MB and reported video memory from 507.27 to 549.21 MB. The counters overlap in unified memory. The profile records five-second endurance samples, which cannot rule out a long-term leak.
* Startup to active simulation measured 297, 330 and 291 ms in the three profiles. A new private Godot shader cache versus a reused 8.41 MB cache measured 775 / 292 ms on the expanded pack and 843 / 287 ms on the compact pack. Compact initial chunk p95 was 453.46 / 90.64 ms. No user or OS cache was cleared. These are engine intervals separate from website startup. The compact test records compilation counts in the JSON report.
* The repeat kept 1,873 of 2,130 desired cell placements across 87 window evaluations (87.9%). It issued 206 requests, discarded zero obsolete completions and peaked at 25 resident cells. Slowest scene attachment was 13.12 ms. Retention measures the resident set. Raw SSD cache hit rate is unknown. The downtown latency samples cover just two replacements, the fast run seven and repeat endurance 151.

| Native choice | Render scale | Shadow atlas | Nearby spots | Parked GPU p95 |
| --- | ---: | ---: | ---: | ---: |
| Performance | 65% | 1024 | 4 | 4.59 ms |
| Balanced | 82% | 2048 | 8 | 3.65 ms |
| High | 100% | 4096 | 14 | 5.63–5.73 ms |
| Ultra | 100% | 4096 | 18 | 7.12 ms |
| Cinematic | 120% | 8192 | 24 | 10.12 ms |

High remains the automatic Apple Silicon choice. The parked test uses a fixed golden-hour view, no active traffic and 240 sampled frames per variant. Disabling sunlight shadows dropped draws from 920 to 422 and GPU p95 to 4.25 ms. Disabling multisampling alone gave 5.22 ms. The lower preset order changed across this short sweep. Treat timings as observations. Cinematic is an optional capture setting in the native pause menu.

## Verification and open limits

The implementation lives on `feature/driving-world-aaa-rendering`, based on [Gaming Simulation PR #7](https://github.com/tseten14/SHERP-AI/pull/7) at `993905e`. The product directory owns the entire change. The original PR, main and the separate Driving branch remain unchanged. No remote branch, public deployment or data upload is part of this preview.

The same camera definitions drive both galleries, the golden-hour movie and weather sweep. The 12 pairs include chase, cockpit, intersection, Central Campus, residential street, retail, sedan, trees, aerial, golden hour, night and rain. The moving scenes use live dynamics. Agent positions and camera settling may vary slightly. Five additional ground-contact checks cover Main and Liberty, Angell Hall, Burton Memorial Tower, the shopfront and surface parking. No comparison frame has been synthesized or retouched.

On the compact build, the network-denied track drove 86.31 m on Metal. The city test visited 79 cells across 1,314.26 m at 800 × 450 with 87 traversal contact checks, zero waiting frames and 8.56 ms p95. Free Roam at 1920 × 1080 High covered 243.47 m in 43 seconds with two occupied player cells, 25 peak resident cells, 2,575 wheel-contact ticks, 72 traffic edge completions, 14 pedestrian arrivals, 29,878 animation ticks, seven audio tracks and 8.69 ms p95. This verifies engine playback and recorded sound. Speaker output was not measured.

The retained driving tests exercise acceleration, braking, reverse, wall contact, signals, crossing rules, pause, controls and navigation. The 114-second congestion test permits an individual actor to wait on a clipped dead end. No general gridlock fix or truck-routing change was made. The browser Driving Simulation owns truck dimensions and routing. There were no changes to the website layout, launcher protocol, world selection, account gates or other products.

All 17 product Node tests and 32 Python tests passed. The headless Godot suite included 1,342 vehicle checks, 155 stream-window samples, 54 lifecycle checks, navigation, controls, 380 signal samples and eight traffic scenarios. The compact pack's four headless browser tests covered six end-to-end journeys. These included driving, pausing, changing graphics, camera and fullscreen, reload during play, rejecting a damaged asset, recovery and repeat launches. Click to playable spanned 846–1,122 ms. Each process released the session lock. The earlier expanded-pack session had a slower 6,824 ms first launch. No isolated cause is established. In both runs external connections were denied and the real launcher stayed on loopback.

The local HTML review passed a separate offline headless test. All 12 comparison pairs and ten weather images decoded. Paired playback started on both H.264 videos. The 375, 768 and 1,440 pixel layouts had no horizontal overflow. FFmpeg decoded both 1080p recordings with 48 kHz stereo AAC. The locally cached standalone FFmpeg 9 binary was used because the system build referenced an unavailable libx265 version. No system packages were changed.

The read-only geographic comparison against PR #7 verified 8,573 features, 7,150 edges, 4,049 motor lanes, 74 curb meshes, 88 near-mesh geometry inputs excluding paint, 85 pedestrian tiles, 262,144 elevation samples, ten street stations and the original NAIP texture registration. Worst per-cell projected roof symmetric difference was 0.02701 m². All 1,042 footprints had a roof sample in the modeled height range, allowing 3.5 m for pitched roofs. The source policy uses 22 explicit heights, 315 floor counts, 93 LiDAR estimates and 612 other estimates, with a bespoke tower crown. The ten mapped bridges are pedestrian ways. Modeled 4.2 m layer offsets and planar pedestrian tiles cannot certify multilevel routing. Seven unsupported via restrictions remain. None of these tests establishes independent survey accuracy.

**Scope decision.** Keep the pilot local. Night windows, wet streets, lane clearances and the cockpit have improved. Repeated upper floors, sparse traffic immediately after spawning, a simplified cabin, seasonal foliage, abrupt clip edges and the expensive combined preset and location switch still limit realism. One peripheral tile with 33 asphalt triangles has no inferred wear mask and uses the neutral shader fallback. Prioritize measured facade references, a dedicated slow-transition trace and longer warm and cold drives before expanding the district or treating it as a release.

## Reproduce on the prepared Mac

The original root and the compact pilot are separate. The preview uses this branch’s native project. Close the game before changing branches. For the local review use the existing authenticated SherpAI page at [127.0.0.1:3279/gaming-simulation](http://127.0.0.1:3279/gaming-simulation). Its game service listens on loopback port 3278. Select Ann Arbor Free Roam and launch. To run the same pack from a fresh local server, use the following from the repository root and open the printed URL.

```sh
D="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
export SHERPAI_GAME_DATA="$D/profiles/photo-compact"
export SHERPAI_GODOT="$D/tools/Godot.app/Contents/MacOS/Godot"
npm run dev
```

To return to the original data, close the game, use PR #7's matching project and unset the two overrides. The previous data and gallery have not been replaced. Do not copy the compact PCK alone over a previous installation. Its shaders, scene definitions, gameplay catalog and disk data must stay together.

Run verification from `products/simulation/gaming-simulation` in a shell with the same variables. The launcher test requires a current local host build. Run only one Metal session at a time.

```sh
P="$D/envs/world/bin/python"
G="$SHERPAI_GODOT"
npm test
"$P" -m unittest discover -s worldbuild -p 'test_*.py'
"$P" worldbuild/asset_registry.py --check
"$P" tests/compare_geography.py "$D/ann-arbor" "$SHERPAI_GAME_DATA/ann-arbor"
for lod in source near far; do "$P" worldbuild/measure_paint.py --lod "$lod"; done
offline_game_check() { /usr/bin/sandbox-exec -f tests/offline.sb "$@"; }
for test in finish_pack texture_read stream_priorities people_visuals vehicle_visuals roam_physics roam_network roam_nav roam_traffic roam_preferences roam_lifecycle; do
  offline_game_check "$G" --headless --path native --script "../tests/$test.gd"
done
offline_game_check "$G" --headless --fixed-fps 60 --path native --script ../tests/roam_congestion.gd
offline_game_check python3 tests/offline.py
offline_game_check python3 tests/offline.py --city
offline_game_check python3 tests/offline.py --roam
offline_game_check "$G" --path native res://ann_arbor/world.tscn -- --landmark-qa --street-review
offline_game_check python3 tests/site_native.py
offline_game_check "$G" --path native --script ../tests/roam_render.gd -- --quiet-window
```

Paint face centers were 3.998–4.003 mm above their asphalt supports. All 39,255 source, 39,255 near and 37,425 far samples were on the carriageway with zero buried or over-20 mm samples. The test covers face centers and cannot detect every edge artifact.

Use a unique label to preserve evidence. Set `FFMPEG` to a working local H.264/AAC encoder if it is absent from PATH. The cache check needs a data root under macOS Application Support. Its scratch project uses a new user directory. The game never reads these captures.

```sh
label="audit-$(date +%Y%m%d-%H%M%S)"
python3 tests/cache_check.py "$label-cache"
for mode in profile gallery movie weather; do
  target="$label"
  if [ "$mode" = weather ]; then target="$label-weather"; fi
  offline_game_check "$G" --path native res://free_roam/audit.tscn -- \
    --label="$target" --audit-mode="$mode" --endurance=135 --revision="$(git rev-parse --short HEAD)"
done
"$P" tests/photoreal_review.py "$D/profiles/photo-993905e" \
  "$SHERPAI_GAME_DATA/profiles/$label" "$SHERPAI_GAME_DATA/profiles/$label-weather"
```

The existing local report is under `profiles/photo-lab/profiles/photo-final/review/index.html` below the original root. Its media links are relative to the three private capture folders. The weather sweep includes the precipitation fix. The paired drives were recorded before the lossless texture repack. Retain the baseline measurements and private media outside Git.
