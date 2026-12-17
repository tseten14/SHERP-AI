# Munger to Hadley performance review

Run from `products/simulation/gaming-simulation` with the local downloaded Free Roam pack installed. Nothing is uploaded. The script stores each trace, report and screenshot under the private Gaming Simulation data directory in `profiles/munger`. The optional [Munger block](munger-block.md) is a separate bake. Its absence leaves the original scene intact.

## Reproduce the test

```sh
python3 tests/munger_report.py --run drive --cap 60 --original-munger
python3 tests/munger_report.py --run drive --original-munger
python3 tests/munger_report.py --run views --original-munger
python3 tests/munger_report.py --run views
python3 tests/munger_report.py --run window
python3 tests/munger_report.py --run retina
```

The first two commands isolate the old cap from the current render rate on the original city. The second pair isolates the building by keeping rendering uncapped in both versions. To time the current drive including the prototype, omit `--original-munger` from the second command. The commands enforce Dummy audio, a muted master bus, local network policy and a real Metal adapter. Run them one at a time. A numbers-only headless physics test cannot substitute for these.

The test uses the same two saved geographic destinations as Driving Simulation. On the Gaming Simulation graph, it starts southbound on Thompson at Munger Graduate Residences and ends on the closest drivable segment of Washtenaw near Hadley. The projected lane distance is 1,308.21 m. The route includes East Madison, South State, South University, Church and Geddes. The scripted driver checks the connected lane IDs, steers a sedan through six turns and applies the existing controls on physics ticks. Traffic, stopping and cornering affect the elapsed time and measured wheel path. The reported contact count is the number of physics ticks with a body contact. A reset, large discontinuity, stall, missing turn or failure to reach the end invalidates a full run.

The offscreen drive uses a 1280 × 720 viewport with fixed Cinematic settings, 120% internal scale, clear weather, the chase camera and eight traffic vehicles. It warms up the car and streaming window before recording. It calls the normal game physics handler once per physics tick, with Jolt still advancing at 60 Hz. The renderer is independent. Non-presenting draws allow testing while the window is minimized. These wall intervals measure application throughput. They cannot establish how many frames the display presents.

The separate `--run window` test opens the maximized game at the desktop viewport and counts only changes in the engine draw counter. Keep it visible during measurement. It never requests a manual draw. It uses the existing Automatic graphics controller with its 16.67 ms GPU budget and keeps display synchronization enabled. It rejects runs where Godot reports a hidden window. The scripted test keeps the player's settings file untouched. When presentation is unavailable, `--run retina` exercises Automatic offline at the same 3024 × 1834 pixel dimensions as this Mac's maximized viewport. Label this run offscreen. Neither path can measure panel scanout.

* Average FPS is frame count divided by elapsed seconds. The 1% low is the reciprocal of the mean of the slowest 1% of frame intervals, rounding the number of intervals up. P99 is reported separately.
* The CSV records viewport GPU and render CPU measurements, draw calls and triangle primitives for the visible and shadow passes, memory, cell counts, attachment and pipeline counters. The two passes count geometry submitted twice when appropriate. The combined count excludes UI and auxiliary viewports.
* Peak resident size is the macOS process RSS reported by `/usr/bin/time -l`. Godot static, texture, buffer and video memory counters overlap on unified memory. Do not add them.
* For each still camera, freeze motion, warm 60 frames and sample the next 150. Save the PNG after the timed window. Traffic poses and GPU clocks can differ between launches.

## In-page delivery

After building the web host, run each of the following separately. The first test holds still at Main and Liberty for twelve seconds, then checks driving and pause behavior. The second drives the full benchmark from the authenticated local page, using the downloaded city with its optional prototype.

```sh
data="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
export SHERPAI_GAME_DATA="$data/profiles/downloaded"
export SHERPAI_WEB_CAPTURES="$data/profiles/munger/web"
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/site_native.py --web-fps
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/site_native.py --web-munger
```

Play here uses the existing 1280 × 720 JPEG transport at both presets. The short Liberty test selects Quality, stored as `high`. The full drive selects Cinematic to match the native drive. Headless Playwright records completed canvas draws between the first and last driver ticks, excluding launch and teardown. The native sender has one worker job and one outgoing packet. Drawing the next image overlaps encoding the previous one. A slow consumer never accumulates a queue of stale images. The web counter counts successful canvas submissions per second, which can differ from native throughput and display scanout.

Performance and Balanced remain opt-in. They reduce internal resolution, shadow range and post-processing. Quality retains the old High settings. Automatic, Ultra, Cinematic, saved preferences and gameplay defaults are unchanged.

## Measurements on this Mac

The 12-second Liberty test held the camera, car, scene, 1280 × 720 viewport, Quality preset and JPEG quality (0.91) fixed. Each test used the real local player, muted, with external connections blocked. These are application throughput measurements on the Apple M5 Pro. They do not predict display refresh.

| Web change | Canvas FPS | 1% low FPS | Median interval | Mean draw / readback / JPEG |
| --- | ---: | ---: | ---: | ---: |
| Original cap and serial handoff | 59.91 | 40.96 | 16.70 ms | 1.23 / 7.30 / 4.50 ms |
| Remove game cap | 67.74 | 41.15 | 13.80 ms | 1.35 / 6.20 / 4.38 ms |
| Overlap draw and encoding | 142.74 | 64.15 | 6.70 ms | 1.22 / 5.07 / 4.44 ms |

The worker previously had to finish before the next draw could begin. Now the next draw and GPU readback can proceed while that worker runs. Stage measurements overlap and should not be added. The early tests used different traffic arrival times. After a stall near Church Street, the scripted driver was changed to yield before turning or merging. Only the matched final driver runs count toward the route comparison.

### Full native drive

The following runs used the original buildings with identical graphics, the revised driver, the same lane sequence and the same installed city. Each reached Hadley within 0.28 m with zero body contact ticks, all six turns, seven stops and continuous wheel contact. The game visited 60 distinct cells with at most 25 resident. Route lengths were 1,294.83 and 1,295.60 m by car motion. Traffic timing varies, so captures are paired by viewpoint and drives by route.

| Metric | 60 fps game cap | Uncapped |
| --- | ---: | ---: |
| Timed frames / seconds | 11,232 / 187.2 | 31,214 / 217.3 |
| Mean fps / slowest 1% fps | 60.00 / 52.67 | 143.65 / 73.42 |
| Mean slowest 1% interval | 18.984 ms | 13.620 ms |
| Wall p50 / p95 / p99 | 16.670 / 17.799 / 18.435 ms | 6.620 / 8.436 / 12.708 ms |
| Worst frame | 22.553 ms | 21.497 ms |
| GPU p50 / p95 | 6.278 / 7.610 ms | 6.011 / 7.048 ms |
| Render CPU p50 / p95 | 0.864 / 1.429 ms | 0.525 / 0.849 ms |
| Visible + shadow calls p50 / p95 | 705 / 917 | 718 / 855 |
| Visible + shadow triangles p50 / p95 | 939,659 / 1,479,013 | 963,982 / 1,715,693 |
| Peak RSS / reported video memory | 1,053.66 / 801.56 MiB | 1,054.25 / 769.56 MiB |
| Peak texture memory | 511.48 MiB | 511.48 MiB |
| Worst chunk attachment | 3.524 ms | 3.739 ms |

The uncapped run had 1,557 physics ticks waiting at a red signal, compared with zero in the capped run. Restricting both traces to one-second bins with at least a metre of progress gave 60.00 and 143.59 fps respectively. One uncapped frame exceeded 16.67 ms, near 908 m. Its reported GPU time was 4.83 ms, and the preceding and following samples had the same stream and pipeline counters. The trace cannot isolate its cause. A strict 60 fps floor has yet to be demonstrated.

Shadows accounted for a median 432 draws and 718,432 triangle submissions on the uncapped run. The 6.01 ms median GPU time is close to the 6.62 ms application interval after removing the cap. No reduced shadow distances, effects, texture quality or geometry distances were used to produce the gain. Existing chunk loading is threaded, with at most one scene attachment per frame. A separate capped attempt reached the finish but logged a Godot pedestrian path query error. It was rejected and rerun. Those two native traces predate the pedestrian search correction below.

### One-block captures

Each camera uses the same transform, field of view, light, 3D scale and cap on both sides. These are short independent captures. Scheduling and clock differences can affect the wall times.

| Camera | Original wall / GPU median | Prototype wall / GPU median |
| --- | ---: | ---: |
| Thompson frontage | 5.234 / 5.204 ms | 6.895 / 5.842 ms |
| Approach | 5.157 / 5.140 ms | 6.901 / 5.566 ms |
| Entrance | 5.641 / 5.622 ms | 6.899 / 6.359 ms |

### Pedestrian search regression

A pedestrian on Church Street requested a destination on an unreachable sidewalk. The original query logged an engine error in one capped drive and both initial full web drives. Replaying the exact points on the same nine loaded regions reproduced the error at the default search limit and at 4,096. Explicit 8,192 and 16,384 limits each avoided it in 50 probes. The game now uses a bounded 16,384 search with path metadata disabled. Both endpoint checks still apply. A diagnostic headless comparison found the same 135 filtered path lengths, zero contacts, and a 0.416 ms p95 query time including instrumentation. This correction affects pedestrian path queries only. It leaves vehicle physics, signals, lane choice, collision bodies and the 60 Hz physics clock intact.

Run the isolated sidewalk and cross-tile regressions from the product directory.

```sh
data="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
export SHERPAI_GAME_DATA="$data/profiles/downloaded"
for check in munger_nav roam_nav; do
  /usr/bin/sandbox-exec -f tests/offline.sb "$data/tools/Godot.app/Contents/MacOS/Godot" --headless --audio-driver Dummy --path native --fixed-fps 60 --script "$PWD/tests/$check.gd"
done
```

### Web runs excluded from acceptance

An earlier Quality attempt stalled at 618 m. The two Cinematic drives before the pedestrian correction completed but failed the zero-error check. They averaged 100.16 and 109.33 submitted fps with 38.69 and 51.37 fps 1% lows. The first took 47.87 seconds from engine startup to playable and had 252 ms and 237 ms gaps in the first four seconds of driving. The repeat reached playable in 3.78 seconds. Its worst interval was 28.1 ms. These observations do not establish a single cause for the stalls.

### Final installed prototype

Both completed drives below used the LiDAR-adjusted Munger scene and the corrected pedestrian search. Both reached the destination within 0.28 m with all six turns, seven stops, no body contacts, and 60 distinct cells with at most 25 resident. Each used the same 60 Hz physics, game assets, resolution, clear weather and fixed Cinematic settings. The Play here measurement also includes the local JPEG transport and a headless browser. It counts successful canvas submissions. Neither column measures physical panel presentation or full Retina resolution.

| Full 1.31 km run | Metal, non-presenting | Play here, canvas |
| --- | ---: | ---: |
| Frames / elapsed | 31,128 / 217.3 s | 21,354 / 220.9 s |
| Average / 1% low fps | 142.96 / 62.58 | 96.68 / 38.26 |
| Mean slowest 1% time | 15.98 ms | 26.14 ms |
| Median / p95 / p99 | 6.61 / 8.41 / 12.90 ms | 9.40 / 15.50 / 20.60 ms |
| Frames over 16.67 ms | 4 | 678 |
| Worst interval | 580.27 ms | 54.40 ms |
| Median GPU time | 6.07 ms | 6.16 ms |
| Median 3D draw calls with shadows | 718 | 714 |
| Median triangle submissions with shadows | 963,830 | 949,760 |
| Peak game RSS, excluding browser | 1,067.78 MiB | 1,404.66 MiB |
| Peak reported video memory | 801.56 MiB | 801.56 MiB |

The 60 fps floor was missed in both tests. Around 61 m into the final native run, three intervals measured 107.60, 580.27 and 22.79 ms. At the longest interval the viewport reported 20.57 ms GPU and 0.43 ms rendering CPU. The queued cell, attachment and draw pipeline compilation counters did not change across these three intervals. That telemetry does not explain the entire delay.

A separate 22-second replay covered the first turn and 134.20 m of the route. The long hitch did not recur. Twelve of 3,035 intervals exceeded 16.67 ms, all within the first 15 m, with a maximum of 32.21 ms. This partial replay is excluded from the full-route results.

In the successful web run the prototype was present at departure. The game was playable 4.06 seconds after engine startup and 5.55 seconds after the click. The native scene drew 21,397 frames. Later in the run the average worker encoding time rose from 4.08 ms in the first 30 one-second samples to 10.75 ms in samples 181–210. Readback time rose from 6.73 to 8.55 ms. These timings help locate the delivery bottleneck but do not establish a cause for the slowdown. The signed-in session exited and released its lock. No reduction in resolution, shadow settings or JPEG quality was introduced.

## Follow-up on frame pacing and the standalone download

The launcher used to check thousands of navigation files on the same event loop serving the web frames. Its status poll runs every 800 ms. In the earlier installed web trace, 45 of the 47 intervals over 30 ms fell in the same 40 ms portion of that cycle. In a separate 120-request test the installed city's warmed status check went from 5.46 ms to 0.031 ms median. Only positive packed-city status responses reuse the catalog and directory revision check. Launch still verifies the assets and hashes before starting Godot.

In a short instrumented drive, the engine signaled two draws during a single update when the HUD changed. The [Godot render loop](https://github.com/godotengine/godot/blob/master/main/main.cpp) can submit a draw to service pending resources even with automatic presentation disabled. Play here and the non-presenting benchmark now take the completed draw once before the next camera update, forcing a draw only when necessary. Timed native drives buffer numeric rows until the end. The native FPS label counts draw advances, independently of the number of updates. The browser still counts canvas submissions.

| Play here at 1280 × 720 Cinematic | Earlier prototype | Follow-up |
| --- | ---: | ---: |
| Average fps | 96.68 | 96.18 |
| 1% low fps | 38.26 | 58.94 |
| Minimum frames in any full second | 56 | 64 |
| p99 interval | 20.60 ms | 15.80 ms |
| Worst interval | 54.40 ms | 26.50 ms |
| Intervals over 16.67 ms | 678 | 69 |
| Intervals over 33.33 ms | 34 | 0 |

The follow-up reached Hadley within 0.28 m, with all six turns and no contacts. It delivered 20,894 canvas submissions across 217.24 seconds. It kept the same in-page resolution, JPEG quality and preset. The timing improvement is in the slow frames. Average throughput was essentially flat. Encoding and readback still became slower late in the drive. The first 30 one-second reports averaged 4.15 ms for encoding and 6.94 ms for readback. Reports 151–180 averaged 9.66 and 8.64 ms. The data do not isolate the reason for that change.

The native renderer produced 20,897 draws for the in-page drive. Median GPU time was 6.29 ms with a median of 711 draw calls and 930,193 triangle submissions including shadows. The game process peaked at 1,433.33 MiB RSS and reported 801.56 MiB of video memory. Browser memory was excluded. Of the 69 late intervals, 65 occurred after the first two minutes. A short stationary check would miss most of these.

Run the following from the product directory. The strict check exits nonzero if even one recorded interval exceeds 1/60 second. The sliding one-second count measures throughput over every complete second between recorded frames and can pass with individual slow frames. The browser trace excludes unobserved partial intervals at the ends of the recording.

```sh
python3 -m unittest discover -s tests -p 'test_*.py'
python3 tests/munger_report.py --require-60 --web "$data/profiles/munger/web-cadence"/web-*/munger-fps.json
```

### Laptop test at 3024 × 1834

The full offscreen drive with Automatic enabled reached Hadley within 0.28 m after six turns and seven stops, with no body contacts. It visited 60 cells and held at most 25 at once. The existing controller used internal scales from 80% to 110%, with a median of 100%. The game rendered 13,318 frames on the Apple M5 Pro using Metal.

| Metric | Native offscreen |
| --- | ---: |
| Average / 1% low / slowest full second | 70.98 / 57.10 / 57 fps |
| Median / p95 / p99 / worst | 14.16 / 15.91 / 17.05 / 19.43 ms |
| Intervals over 16.67 / 33.33 ms | 224 / 0 |
| Median GPU / CPU render time | 14.17 / 0.40 ms |
| Median draw calls / triangle submissions including shadows | 687 / 942,770 |
| Peak process RSS / reported video memory | 1,093.8 / 2,385.5 MiB |

GPU time was close to the wall interval. Neither full drive met the strict 16.67 ms budget. The resolutions and graphics modes differ, so the table cannot be used to rank web and laptop performance. A windowed drive stalled in traffic around 969 m. A repeat with visibility instrumentation found that Godot could no longer draw the window after about nine seconds. Both attempts were excluded. Sustained on-screen performance remains unverified.

The camera, car exterior, lights, cabin and mirrors interpolate between 60 Hz vehicle poses. This can add up to one tick (16.7 ms) of visual latency. Physics, collisions and controls run as before. In a fixed 120 fps test, the camera moved on all 120 intermediate frames across 120 physics ticks and the collider stayed at the physics pose.

### Offline packaging

The muted, network-denied launch checks used localhost and the Apple M5 Pro Metal backend. The synthetic 800 × 450 track reported a 6.98 ms median and 8.69 ms p95 across 934 frames, with six chunks visited, four resident at peak, a local road texture and engine audio playback. The separate city traversal streamed 91 chunks with at most 25 resident at 800 × 450. The 1920 × 1080 Free Roam check drove 277 m, recorded 17 pedestrian arrivals and seven audio tracks, and measured 8.28 ms median and 10.51 ms p95. These shorter checks exercise the gameplay systems and cannot establish the full route's frame rate.

All five signed-in site tests passed with external networking denied. They exercised native driving and settings, navigation while a session runs, checksum failure and recovery, repeated launch and clean shutdown, and in-page controls including pause and exit. The embedded drive became playable in 2.53 seconds from the click. The packaged engine passed the block, interpolation, physics and graphics tests. The Finder double-click itself was not exercised because the ordinary command starts with sound.

The private Finder and ZIP package can be rebuilt into a fresh output directory. The input profile must match the current Liberty catalog. The optional prototype includes its shader and attribution. The user's installed city and settings are independent of this archive.

```sh
python3 scripts/package_city.py --data "$data/profiles/liberty" \
    --munger-profile "$data/profiles/downloaded" --output "$data/builds/new/Ann Arbor" --zip
```
