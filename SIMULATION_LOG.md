# Driving Simulation development log

## Current milestone

The local Driving Simulation at `/maps/realworld-simulation` now skips redundant map-window handoffs, draws route guidance in the street, and renders a modeled Michigan Theater frontage and sidewalk on East Liberty. The starting commit was `35adbbd`. This iteration is available in the local working tree and local production preview.

Tesla Reality View informed the product target for a continuous vehicle-centered scene and road-level navigation cues. Ann Arbor is rendered from geospatial inputs and simulated actors. The theater model is an interpretation of the photographed façade, fitted to its existing footprint. The 2024 reference images were used for shape and material review. The browser renders original meshes rather than the photographs. [Tesla demonstration](https://www.youtube.com/watch?v=eNBqkc7V1nU) · [Michigan Theater exterior reference](https://commons.wikimedia.org/wiki/File:Michigan_Theater,_Liberty_Street,_Ann_Arbor,_MI_-_54381174126.jpg) · [Detail reference](https://commons.wikimedia.org/wiki/File:Michigan_Theater,_Liberty_Street,_Ann_Arbor,_MI_-_54381174241.jpg)

## Baseline

- Production build, TypeScript, and the initial 33 focused tests passed. ESLint reported 21 warnings and zero errors before changes.
- The fixture follows East Liberty from Main to State, about 640 m, with a 250 m map radius, Balanced, 2× playback, and traffic and pedestrians enabled. The route response was pinned while the normal browser UI, geographic API, worker, simulation, and renderer ran. This isolates drive and render behavior from routing-service latency.
- The hardware run used a 1280 × 800 viewport in headless Chromium on Apple M5 Pro with ANGLE Metal. The metric records screen animation-frame intervals. Each baseline drive crossed eight map handoffs. The first had a 349.9 ms maximum frame and two frames over 33.5 ms. The second had a 16.8 ms maximum and zero frames over that threshold. Both drives had a 16.8 ms p99 interval.

## Iterations

1. **Streaming.** In two baseline drives, the initial look-ahead repeatedly shifted the scene center by only a few metres. The streaming planner now skips proposed centers less than 20% of the scene radius from the current center. Upcoming coverage and the existing edge checks are still used. The initial post-fix candidate showed four handoffs per drive over the same route, a 16.8 ms p99 interval, and zero frames over 33.5 ms in both runs.
2. **Navigation.** Instanced chevrons follow the existing route, with placement on the sampled road or bridge surface. They respect viewport overlays, stop at the loaded scene boundary, and clear at the end of the route. The browser check confirms that guidance appears in the normal route flow. The navigation cue does not affect route position or collision.
3. **Map fidelity.** An exact footprint and frontage match confines the landmark to the Michigan Theater's south-facing wall along East Liberty. The mapped shell remains the collider. The paved apron follows terrain and ends at the estimated curb from the existing road width. Matched street-height captures verified the wall, apron and subsequent marquee and ornament refinement. The finished architectural batch is 378 triangles on the local archive.

## Verification

| East Liberty drive | Map handoffs | p99 interval | Worst frame | Frames over 33.5 ms |
| --- | ---: | ---: | ---: | ---: |
| Baseline, Balanced 2×, run 1 | 8 | 16.8 ms | 349.9 ms | 2 |
| Baseline, Balanced 2×, run 2 | 8 | 16.8 ms | 16.8 ms | 0 |
| Refined, Balanced 2×, run 1 | 4 | 16.8 ms | 16.8 ms | 0 |
| Refined, Balanced 2×, run 2 | 4 | 16.8 ms | 16.8 ms | 0 |
| Refined, Balanced 1× | 4 | 16.8 ms | 16.8 ms | 0 |
| Refined, Balanced 1×, default 2 km radius | 0 | 16.8 ms | 66.6 ms | 1 |
| Refined, Reality+ rain at 21:00, first run | 4 | 16.8 ms | 533.3 ms | 7 |
| Refined, Reality+ rain at 21:00, repeat | 4 | 16.8 ms | 16.8 ms | 0 |
| Refined, Reality+ rain at 21:00, reflection bypass diagnostic | 4 | 16.8 ms | 16.8 ms | 0 |
| Refined, Reality+ rain at 21:00, Chromium shader disk cache disabled | 4 | 16.8 ms | 33.4 ms | 0 |

The 2 km window already covered the complete East Liberty route. The first rainy Reality+ run had rare main-thread stalls clustered near handoffs. Later runs completed smoothly with both the original reflection pass and the diagnostic bypass. The evidence leaves first-use shader cost and other transient startup work open as possible causes. The production reflection pass stays enabled.

The production build `ygx0db4kvMkjOPYKmeqUt` passed. The focused Chromium run passed all 48 tests, including the one-simulated-hour traffic stability case, route playback through scene transitions, surface geometry and street asset checks. A subsequent focused run passed the new turn and rebase test, the theater test and sign-in setup. ESLint found zero errors in the edited sources and retained the existing image-element warning in the simulator. The raw traces, matched theater captures and capture scripts are attached in the conversation.

## Remaining release evidence

1. A performance claim beyond this setup requires repeated cold and warm runs through downtown, campus and a faster road, including turns and long periods of streaming. Repeat the rainy-night investigation on a fresh host or graphics driver and include lower-powered hardware and a production-like network.
2. Visual sign-off requires matched moving views over a multi-block route. Michigan Theater is one authored frontage. The buildings beside it still use the generic reconstruction. The KartaView metadata check for Main and Liberty, Michigan Theater and South State returned dated entries from 2016–2018. That partial query establishes candidate reference material, with no verified current coverage or multi-view reconstruction suitability. [KartaView nearby imagery API](https://kartaview.org/doc/photos)
3. Check uncached live route calculation, route cues through a mapped intersection, and fallback when a street detail asset is unavailable.
4. Keep mapped geometry, archival reference details, and simulated activity identifiable when presenting the scene.
5. Track GPU and main-thread work across a sustained drive. Recheck the first-use asset and shader cost before any wider renderer migration.

## December 13, 2026 · Driving branch · work in progress

Base 35adbbdf122d9a219bd6d11cf2d8da5b7508fcc3. Carried the local edits and log into an isolated worktree. The above historical results predate the following runs.

1. Baseline mZMk4Fj1_582nKDhPlBBK. 52 checks including setup passed. Headless Chromium 159.0.8154.6, ANGLE Metal Apple M5 Pro, 1280 × 800. East Liberty from Main to State, car, simulated population on, fixed route response, clear 14:00. Balanced 2 km 1× first and repeat p99 16.8 ms, maximum 83.3 and 66.6 ms, one frame over 50 ms each. Balanced 250 m 2× both p99 and maximum 16.8 ms with four swaps each. First means a fresh browser process with local server and OS caches potentially warm.
2. SCCoFkiI9la5JFYLXYyYu. World Simulation uses contrasting pavement edges and varied commercial frontage materials. Driving had green verges across Liberty retail blocks, a suppressed local median stripe and trim hidden in Balanced. Retained the existing geographic and vehicle assets. Reused junction cuts and ground triangles for inferred curb strips, 3.8 m sidewalks and center paint. The awnings are inferred from street-facing retail footprints. No business identity, measured canopy or new photo is implied. See docs/reality-plus/geography.md and apps/web/map-data/README.md for inherited lidar, imagery and inventory licenses. First driving review exposed the car straddling the new stripes.
3. oFav4k1Qk-576HiUhnqdn. Inferred 1.55 m right offset on the matched Liberty and State segments using the November 23 archive. Same local path for cues, vehicle, collision and traffic reservation. Added a compact turn readout and separated mapped stops from yielding. Aligned probes to half-metre stations and bounded ambient travel by clearance. Tests caught a shifted streaming origin and sub-millimetre residual speed. Preserve the original route origin for requesting a window and settle the residual at rest.
4. yoDQ26lC20iYRrTKsyp-U. Production build and 55 checks passed. Live default car calculation returned HTTP 200 through the planner. Ann Arbor Offline uses local streaming. The SHA-256 verified street graph has 17,742 lines, 3,256,367 JSON bytes and a provisional 78 MB working estimate (24×, unmeasured). The local server supplies the 93,925,376 byte archive and existing assets. A page reload with non-loopback, remote terrain, transit and live route requests blocked calculated a fresh Main/Liberty to State route and arrived at 8× before returning Online. No blocked requests observed. This is not Full Preload.
5. nHSaNBBNz2_ylV5g8P58V. Kept the original running gear and camera rig, rounded the Liberty–State turn over a short arc and adjusted lane spacing on three-lane State. Increased night beam intensity, revised daylight and kept reflections. See [paired captures and reproducible measurements](docs/realworld-driving/README.md). In sampled 4× Main–Liberty–State drives with traffic off, maximum frame intervals for Chase day, Chase rain, Driver day and Driver rain were 183.3/349.9/66.7/333.3 ms on the carried baseline and 66.6/66.7/66.7/66.6 ms here. Capture affects timing. All four revised recordings include three frames above 33 ms. Driver daylight gained one such frame. This does not establish a causal speedup or rule out single-frame gaps. Night walls remain dark. Repeated windows and simplified shops are still visible. No new measured façades were available.
6. TM5eXNL1_QOG1y6ljNOcL. Added collision for fence, wall, retaining wall and guard rail segments. Allowed marked crossing pedestrians to finish despite the simulated route reservation. Corrected invalid fixture features that lacked a source. Passed 60 checks including a wall stop, pedestrian crossing and recovery at 8×, lead stop, bus, window changes, sedan and articulated vehicle probes, damaged street cache and the simulated-hour test. Earlier slow browser runs timed out in the long UI case. The final suite explicitly selected ANGLE Metal. See the [pack measurements and source review](docs/realworld-driving/README.md). Precomputed all 400 cells in a persistent headless browser in about 153 s. With nonlocal requests, live route, remote tiles, transit and world endpoint blocked in Playwright, the prepared downtown journey arrived. A new browser process using the saved pack and a valid local test session calculated a new western route and arrived across a window change. No blocked attempts were logged. An outside destination was rejected. Return to Online worked.
7. tonYMU28I62c6V5IC6g0T. Moved mode switching above the route planner. Added reuse and repair actions. Corrupted the elevation buffer for area 189 in the disposable profile. The app rejected the area. Switched to local streaming, canceled repair, resumed, verified the index and reopened. A screen check then found a prepared-world spawn near the cell origin, and narrow population text overlapping attribution.
8. LcdYuvjln35j_HWeHwPn0. Use the requested location for spawning while retaining the prepared mesh origin. Clear stale contact on seek. Show actual prepared read time and zero mesh generation. Rebuilt successfully. Repeated the damaged-area and cancel/resume journey successfully. Desktop prepared and Online now both show 42.27467, −83.74317 with heading 179°. Checked planner at 390 px and attribution spacing at 320, 390 and 768 px. Moved the mode visibility assertion to initial panel opening after a first check incorrectly expected it to stay visible after scrolling to advanced settings.

### Repeated moving runs

The following [traces](docs/realworld-driving/traces.json) are headless Chromium 159.0.8154.6 on Apple M5 Pro, ANGLE Metal hardware, 24 GiB RAM, 1280 × 800, Chase, car, simulated population on. First and repeat share a local server. Each pair begins in a new browser process. Each pass uses the planner with a pinned route response. Clear daytime is 14:00 and rain is 21:00. Each run had a median near 16.7 ms and p99 of 16.8 ms, with no interval above 100 ms. Counts in brackets are over 33/50/100 ms respectively.

| Build and trace | Route | Swaps | First maximum and counts | Repeat maximum and counts |
| --- | --- | --- | --- | --- |
| nHSa · factoryD | Liberty Balanced 2 km 1× | 0 | 66.7 ms [1/1/0] | 50.0 ms [1/0/0] |
| nHSa · dayD | Liberty Balanced 250 m 2× | 4 | 16.8 ms [0/0/0] | 16.8 ms [0/0/0] |
| nHSa · nightD | Liberty Reality+ rain 250 m 2× | 4 | 33.4 ms [1/0/0] | 16.8 ms [0/0/0] |
| TM5e · fastD | Dexter Ann Arbor Road Balanced 500 m 2× | 5/6 | 16.8 ms [0/0/0] | 16.8 ms [0/0/0] |
| tonY · lastD | Liberty Balanced 250 m 2× | 4 | 16.8 ms [0/0/0] | 16.8 ms [0/0/0] |
| tonY · rainLastD | Liberty Reality+ rain 250 m 2× | 4 | 33.3 ms [1/0/0] | 16.8 ms [0/0/0] |

Maximum sampled simulation CPU was 2.1 ms. The initial factory window grew from 326 to 1,128 geometries and 40 to 55 programs. These changes include first-use work. The short runs cannot establish long-term memory stability. Main draw timings are CPU submission times. A prior 533.3 ms rainy frame remains unexplained. No GPU timer, full asset decode breakdown, all-city residency proof or full test matrix on the last placement-only revision. The release gates remain open for citywide GPU and runtime preload, sustained populated visual review including night and transitions, and expanded truck and turn-restriction coverage. Next run the residency experiment in the linked review, then repeat the same routes with an upload and request counter.

Final LcdYuvjln35j_HWeHwPn0 verification passed 60/60 including sign-in setup in 58.3 s. Ran the existing web Playwright config with the production server on 127.0.0.1:3240, two Chromium workers, headless launch arguments `--enable-gpu --use-gl=angle --use-angle=metal` and the realworld filter. Focused ESLint had zero errors and one existing image-element warning. The personal browser profile was never opened. The test pack is disposable and must be prepared in the intended local profile.

### December 13 · PR verification

Compared [the first PR run](https://github.com/tseten14/SHERP-AI/actions/runs/49079807549) with [the base run](https://github.com/tseten14/SHERP-AI/actions/runs/48673711402). Both had browser timeouts and the same Real Estate map-attribution accessibility failure. Two additional failures needed attention. The simulated signal fixture omitted the new barriers array. The disconnected browser workflow ran out of wall time during route setup on the hosted runner. Added the empty barrier set to the fixture and kept the complete routing, arrival, network isolation and corruption assertions. The offline test now uses Low at 960 × 600 with extra time for CPU rendering. This does not change the application's Balanced default.

Local headless SwiftShader reproduced the signal fixture exception. The offline workflow took 34.1 seconds. A smaller software drawing buffer took 35.5 seconds, so that rendering experiment was discarded. After the test changes, all six mobility and offline checks including setup passed in 28 seconds, with the disconnected journey taking 25.5 seconds. These local timings do not verify hosted CI.
