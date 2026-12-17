# Ann Arbor gameplay quality audit

**15 December 2026 · personal Mac build.** Phase 3 produced playable street driving at `b0216dd` on the accepted `aba0ad9` art baseline. The nine-scenario rendering study compares it with `4d7147b`. A subsequent traffic replay verified the final clearance fix at `d62e766`. It supports local play on the prepared Mac. Repetition in upper floors, sparse perimeter scenery and limited pedestrian animation keep the build below the street-level reference image. Geographic expansion remains gated on that visual target.

## Playable coverage

The projected source clip covers **1.687 km²** around downtown and Central Campus. Eighty-eight 160 m cells include partially covered edge cells. The active lane catalog contains 4,049 directed segments and 5,773 successor links. Eighty-five cells contain walkable Recast tiles, with 30,266 baked polygons. The stream held at most 25 world cells during the acceptance drive. The city PCK grew from 43,515,980 to 45,259,328 bytes. The local manifest selects `city-70ebe794a90fa0c0b08d77b1f27d9d55e4e5453429920ce5f649b75d19b1e01d.pck`. See the GIS source and world preparation report for coverage and provenance. [World report](ann-arbor.md)

## Defects and disposition

| Severity | Status | Observation and verification |
| --- | --- | --- |
| P1 | Fixed | Crosswalks and stripes floated above sloped pavement or disappeared beneath it. In the original bake 266 sampled face centres were below the road and 14,748 exceeded 20 mm clearance. Clipping and interpolating against the actual asphalt triangles yielded 3.998–4.003 mm clearance at 39,683 supported samples. Zero final samples fell below, outside, or more than 20 mm above the road. One-way and asymmetric lane layouts now use the same widths for paint and driving paths. |
| P1 | Fixed | Cars stopped within crossing lanes on Main Street, obstructing the next green. The fixed-seed northbound drive previously stalled about 73.6 m from its start. With upstream stop positions and junction reservations it traveled 242.9 m in 43 seconds. The replay covered two physical cells, 68 NPC lane transitions and ten pedestrian arrivals. |
| P1 | Fixed | The driver camera originally looked through an opaque exterior windshield. A separately rendered cockpit gives a clear view of the road, steering, instrument needles, hood, side framing and a live rearview mirror. The exterior camera checks for obstacles. The cockpit is an original approximation. |
| P1 | Fixed | A stopped driver and a walker beside the car could block each other for multiple signal cycles. A repeatable 16-car congestion test isolated the clearance error. Directed footprint checks restored progress. The test results appear below. |
| P2 | Improved | Detailed tree geometry dominated downtown submission costs. Full trees remain within 44 m, middle-distance trees extend to 110 m and distant crowns use cards. All 2,643 mapped placements remain. Geometry, frame pacing and draw-call tradeoffs are reported below. |
| P2 | Fixed in tested lifecycle | The native audio mixer retained active voices during immediate exit. Shutdown stops voices and waits for mixer retirement. The lifecycle regression covers pause, resume, horn release, model replacement, navigation and exit. |
| P2 | Open | Main and Liberty has the strongest frontage. Cornices, drainpipes, varied shop profiles and recesses distinguish some buildings, but upper-storey modules recur. The residential and overhead views expose sparse perimeter blocks and simple roofs. Entrance positions and tenant identities are inferred where references are absent. |
| P2 | Open | Headlights, signals and nearby lamps establish the night route. Pavement and sidewalk detail falls away outside their footprint. Distant crossed tree cards and some LOD transitions are visible from the aerial camera. |
| P2 | Open | Three skinned characters use licensed idle and walk clips. Pose checks cover limb deformation. A distinct running gait, foot locking on individual stairs and full-route motion capture validation remain open. |
| P3 | Open | The minimap and controls expose the driving state. Physical controller feel, loudspeaker response, display scan-out latency and user comfort during repeated orbit-camera changes need hands-on evaluation. |

No P0 failure occurred in the completed native acceptance runs. Signal timing, traffic volume and pedestrian itineraries are simulated. Individual intersection turning permissions and every building entrance have not been ground-surveyed.

## Materials, vehicle and sound

An asset scan checked 264 GLBs from the optimized city, road details, street trees, cars, people and cabinet. It found 43 distinct material names and verified UV attributes, embedded images and bounded metallic/roughness factors for each referenced primitive. It counted 2,740 base-color, 681 normal, 39 metallic/roughness and three occlusion bindings. glTF assigns base color to sRGB, normals and packed roughness/metallic to linear channels. Native city packing deduplicates 215 textures, builds mipmaps and compresses them for sampling. High uses anisotropic filtering for sized textures. The shader audit establishes material conventions and binding integrity. Outdoor photography or colorimetric calibration would be needed to establish absolute reflectance.

The acceptance drive exercised rain grip, suspension, contact, audio and animated agents with outbound connections denied. The Jolt test separately checked a 16.04 m/s seven-second acceleration, automatic upshift, braking into reverse, steering, handbrake stability and wall impact. Nearby traffic emits spatial road sound. Engine, gear, tire, impact, rain, wind and horn gameplay streams are local. Rain, wheel spray, dust/slip, exhaust and impact use bounded native particle emitters. Rain roughness, golden-hour shadows, daytime storefronts and night headlight falloff appear in the gallery. [Controls and physics](free-roam.md) · [Tool evidence and exceptions](tools.json)

Blender MCP authored the flagship body finish, lamp surfaces and wheel metadata. Hunyuan3D supplied the original cabinet shape for the Blender cleanup pass. MapAnything's controlled MPS reconstruction showed a scale error and the pilot lacks licensed overlapping façade photographs. The city uses GIS and procedural façades under the accepted art decision. Rigged Blender assets and Godot animation cover native playback. [Model measurements](model-evaluation.md)

## Benchmarks and interpretation

The test machine was a 24 GB MacBook Pro with an Apple M5 Pro, 15 CPU cores, 16 GPU cores and macOS 26.7.3. Godot 4.8 Forward+ rendered through Metal into a 1920 × 1080 viewport. The scripted route starts on South Main. The corrections shifted its driving lane by about 1.6 m. The eight short scenarios use High with two seconds of warmup and ten measured simulation seconds each. Endurance alternates downtown and the Central Campus approach every 24 seconds, resets the car to the selected road, and cycles all four presets, five weather states, five cameras, three vehicles and pause/resume. Total distance includes multiple drives after those resets. The endurance profiles cover 180 seconds before and 600 seconds after warmup.

The harness records application frame intervals and per-viewport CPU and GPU times. When macOS suppresses window presentation it explicitly renders a frame. Submitted primitives include render passes. Visible unique triangles, displayed refresh rate, input-to-photon latency, driver upload timing, individual shader compilation stalls and language-level collection pauses were unavailable. Chunk latency measures first observed pending state to scene attachment. Godot texture and video memory counters overlap within unified memory. The parked sweep separately varies sun shadows, occlusion, reflections, anti-aliasing and fog. Filmic tonemapping and local HDR sky lighting remain fixed. The scene uses screen-space effects and directional shadow maps. Contact-shadow isolation and hardware ray tracing were outside the measured setup. Shader and resource creation can affect slow frames, but these timings do not attribute individual spikes.

The full near tree mesh has 27,059 vertices and 18,686 triangles. Its middle-distance version has 6,930 vertices and 4,836 triangles. Decoded position, attribute and index payload falls from 978,004 to 250,776 bytes. The source GLBs are 6,188,964 and 5,461,728 bytes including shared appearance data. The runtime uses 32 m instance batches. Smaller batches permit independent distance selection while increasing the number of draws. Navigation tiles load asynchronously with two jobs in flight. Agent counts are capped and crossing queries use geographic buckets. Static occupancy and lane checks stay bounded by the small local vehicle pool.

## Measured results

| Driving scenario | Car / walker limits | Frame p95 before → after, ms | GPU p95 before → after, ms | After mean FPS | After 1% low FPS | After chunk-ready p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Empty | 0 / 0 | 9.06 → 9.71 | 7.06 → 6.20 | 120.0 | 99.2 | 108.5 |
| Downtown | 8 / 8 | 9.24 → 9.98 | 7.04 → 6.22 | 119.3 | 94.3 | 10.6 |
| Traffic | 16 / 8 | 8.41 → 8.34 | 7.55 → 4.92 | 144.9 | 116.3 | 10.6 |
| Crowd | 8 / 16 | 8.32 → 8.42 | 7.34 → 4.94 | 144.9 | 114.6 | 7.7 |
| Rain | 8 / 8 | 9.24 → 9.82 | 7.38 → 5.97 | 132.1 | 97.7 | 7.6 |
| Night | 8 / 8 | 8.51 → 9.87 | 7.82 → 6.15 | 123.2 | 95.5 | 10.1 |
| Streaming | 8 / 8 | 8.16 → 8.29 | 7.18 → 4.80 | 144.7 | 113.6 | 16.5 |
| Fullscreen | 8 / 8 | 9.28 → 8.45 | 7.17 → 4.67 | 135.6 | 104.0 | 38.5 |
| Endurance | 16 / 16 | 9.31 → 9.02 | 6.82 → 5.55 | 141.5 | 100.7 | 46.3 |

Downtown median submissions fell from 18.51 to 2.48 million primitives. Median draws rose from 485 to 738. Downtown physics p95 rose from 1.48 to 2.11 ms and the combined traffic/pedestrian update from 0.37 to 0.45 ms. Smaller visibility batches cut geometry and GPU time, while CPU and submission costs remain visible. Rain and night also had slower application-frame tails. Fast streaming reached 17.0 m/s. Its p95 chunk-ready time grew from 11.0 to 16.5 ms. Startup from scene initialization to an active car measured 302 and 372 ms with local filesystem caching available. Single-run differences include window scheduling and visible traffic.

The table uses 1,000 divided by the 99th-percentile frame interval for the 1% low. The portable dataset also includes median FPS, 0.1% low, CPU-render, physics and AI p95, draw calls, primitive submissions, memory counters, travel, weather, duration and samples. Short-case 0.1% tails contain very few observations. Endurance uses a 4,096-sample deterministic reservoir in the polished harness. [Measured profile](gameplay-profile.json)

### Isolated rendering costs

A parked golden-hour view used 90 settling frames followed by 240 measured frames for each variant. The two High measurements bracket repeatability. Changes smaller than that variation have little individual explanatory value. Quality presets change render scale, shadow atlas and distance, AA, reflections, occlusion, mip bias, foliage density and simulation radius. Low and Medium render at 0.65 and 0.82 scale, High and Ultra at full scale. High uses MSAA 2×, Ultra also enables TAA. The M5 Pro defaults to High.

| Variant | Median GPU, ms | GPU p95, ms | Frame p95, ms |
| --- | ---: | ---: | ---: |
| High reference | 4.19 | 4.42 | 8.04 |
| No sun shadows | 3.17 | 3.82 | 8.04 |
| No ambient occlusion | 3.99 | 4.82 | 8.00 |
| No screen reflections | 3.76 | 4.50 | 7.46 |
| No multisampling | 3.66 | 4.04 | 7.59 |
| No fog | 4.26 | 4.86 | 7.55 |
| Low | 2.49 | 4.34 | 7.78 |
| Medium | 3.07 | 3.87 | 7.63 |
| Ultra | 4.91 | 5.52 | 7.57 |
| High repeat | 4.26 | 4.91 | 7.55 |

### Endurance and memory

Original · 182 simulated seconds including warmup, 207.5 wall seconds, 1313 m driven across reset cycles. Static allocation sampled 180.8 → 206.3 MB, range 177.4–211.0 MB. Object count ranged 4,745–5,247. Peak process RSS was 829.5 MB and peak macOS physical footprint was 1.57 GB across the full nine-case process. The fleet completed 778 lane segments and pedestrians reached 35 destinations during the sampled endurance window.

Polished · 602 simulated seconds including warmup, 604.4 wall seconds, 4568 m driven across reset cycles. Static allocation sampled 190.4 → 211.8 MB, range 185.6–218.9 MB. Object count ranged 6,175–7,205. Peak process RSS was 750.8 MB and peak macOS physical footprint was 1.70 GB across the full nine-case process. The fleet completed 2506 lane segments and pedestrians reached 175 destinations during the sampled endurance window.

The polished run sampled texture memory from 86.2 to 327.8 MB. The maximum resident cell count was 25. Location, vehicle, camera, renderer and texture budgets change during each cycle. From minute three onward, static allocation stayed between 210.7 and 218.9 MB while the test continued switching scenes and presets. The final seven-minute plateau provides bounded evidence for this workload. Multi-hour behavior remains unmeasured.

### Congestion and crossing clearance

In the original zero-input 114-second congestion probe, a Main Street driver and a walker yielded to each other for over 95 seconds. One walker was 1.98 m to the side of the car, outside the 1.72 m body. Cars and walkers now evaluate directional body clearance, including pedestrian radius and a forward margin for moving traffic.

| Same 16-car probe | Before clearance fix | After clearance fix |
| --- | ---: | ---: |
| Completed lane segments | 206 | 289 |
| Pedestrian arrivals | 24 | 41 |
| Longest individual stop on a through lane | 106.6 s | 28.6 s |
| Player/traffic physical contact entries | 0 | 0 |
| NPC box-overlap episodes sampled at 10 Hz | 0 | 0 |

The player coasted 50.7 m with zero driver input in the polished simulation. In a separate run the car was physically parked for all 114 seconds. Traffic completed 267 segments and 47 pedestrians arrived. A following car remained 4.90 m behind the parked player. Neither the parked nor the coasting run produced a whole-fleet standstill. An NPC that reaches a visible terminal lane may wait there until it leaves the camera view. Cars complete directed lane segments and return to a local pool at the boundary, so a door-to-door completion percentage has no defined denominator.

The post-fix 43-second offline driving replay covered 245.4 m across two physical cells, with 74 traffic lane transitions and 13 pedestrian arrivals. Its application-frame p95 was 9.92 ms. The gameplay renderer, local scene pack and capture settings are the same as in the nine-case comparison. Final-commit validation logs and a fresh native profiling run live under the local data root in `profiles/verified-d62e766`.

## Native evidence and reproduction

Under the local game data root, `profiles/phase3-b0216dd` and `profiles/polish-4d7147b` contain the before and after full-resolution captures, A–I JSON profiles and logs. The latter directory contains the two paired review sheets and H.264 gameplay recording under `review`. The recording runs 11.95 seconds at 1920 × 1080, with H.264 variable frame timing and 48 kHz stereo AAC from the native mix. Gallery views 03 and 07 inspect different subjects from the same campus approach. The 12 indexed gallery images are distinct from the 12 consecutive acceptance captures under `acceptance`.

Run these from the product directory on the prepared Mac. Use a new label to preserve existing evidence.

```sh
D="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
G="$D/tools/Godot.app/Contents/MacOS/Godot"
LABEL=local-review
for MODE in gallery movie profile; do
  /usr/bin/sandbox-exec -f tests/offline.sb "$G" --path native res://free_roam/audit.tscn -- \
    --label="$LABEL" --audit-mode="$MODE" --endurance=600 --revision="$(git rev-parse --short HEAD)"
done
"$D/envs/world/bin/python" tests/gameplay_review.py "$D/profiles/phase3-b0216dd" "$D/profiles/$LABEL"
"$D/envs/world/bin/python" worldbuild/measure_paint.py
python3 tests/inspect_materials.py
/usr/bin/sandbox-exec -f tests/offline.sb "$G" --path native --script ../tests/roam_render.gd -- --quiet-window
/usr/bin/sandbox-exec -f tests/offline.sb "$G" --headless --path native --fixed-fps 60 --script ../tests/roam_congestion.gd
```

The media builder accepts an absolute ffmpeg executable through the FFMPEG environment variable. Its `--images-only` option regenerates the two before/after sheets independently.

## Checkpoints

| Commit | Verified change |
| --- | --- |
| `aba0ad9` | Accepted Ann Arbor street art |
| `b2ab448`, `ab2b7e0`, `0957379`, `b0216dd` | Offline Free Roam assets, Jolt, traffic, pedestrians and local launch |
| `7ad533a` | Surface-conforming paint, directional lane geometry and architecture details |
| `b531154` | Tree simplification and spatial LOD batches |
| `661f194` | Junction clearance, occupancy and streamed pedestrian navigation |
| `4d7147b` | Cockpit, local audio, graphics presets, capture and performance scenarios |
| `d62e766` | Measured pedestrian clearance and junction queue recovery |

Production dependency reviews for the root and the game each reported zero known vulnerabilities.

The Phase 3 full web suite reported 337 passes, 11 skips and five failures. The pre-feature web suite already failed on the Driving Simulation ground-view companion link and three Companion workspace expectations. The additional Phase 3 failure occurred in Real Estate. The native product tests, GIS checks, core Node tests and production build passed that checkpoint. The final verification also exercises the network-denied track, fly-through and Free Roam and compares the current headless web suite with these independent baselines.
