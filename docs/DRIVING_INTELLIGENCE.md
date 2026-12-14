# Driving interactions in Ann Arbor

Use **Driving Simulation → Ann Arbor Offline → Calculate route → Start route**. The Munger to Hadley preset takes the Thompson Street turn at East Madison. Leave traffic enabled under **Scenario controls → Population settings**. To exercise the detour, select **Road closure** after calculating the route.

Enable **Show viewport overlays** and **Scenario controls → Simulated perception** to inspect actor boxes, motion vectors, stopping distance and the playback decision. A yield should release automatically when the driver has space and priority. A paused trip requires **Resume**. **Pause simulation** also stops the surrounding traffic.

This is an interactive simulation of reconstructed streets. It does not control a real vehicle. Passing these tests does not establish real-world driving safety or suitability for autonomous vehicle control.

## How a step works

The [Driving source map](../apps/web/src/features/realworld/README.md) links each stage to its implementation. The online [route endpoint](../apps/web/src/app/api/map/route/route.ts) is shared with other workspaces.

1. **Route.** The online endpoint sends the selected costing and optional bounded Ann Arbor avoidance point to Valhalla. Truck dimensions and restrictions stay in force. Offline car routing uses the directed graph, expanded turn states, shared vertices and indexed A* heap in `offline-network.ts`. Dated local notices filter matching named segments. An optional exclusion tests distance to the whole segment, including long edges whose vertices lie outside the five-metre radius.
2. **Lane and trajectory.** The route is matched to lane geometry and sampled by distance. The controller advances the existing speed profile only as far as allowed. Ambient drivers select legal outgoing edges, evaluate adjacent gaps on multi-lane roads and blend lane offsets. Through traffic keeps the offset through aligned junctions. Sharp left branches delay the taper to the last four metres. On a median shorter than four metres, a turn from the junction centre toward an aligned exit applies only the fraction of the lane shift attainable over a six-metre transition. The receiving lane uses the same offset at the joint. A through movement that already has a lane keeps its offset.
3. **Perceive.** `explorer.ts` and `traffic-network.ts` use actor positions, heading, speed, body dimensions, deck and route geometry. No images, remote inference or camera visibility assumptions enter this loop. Walkers, fleet models, parked cars, synthetic shuttles, transit observations and a roadwork barricade use simulation data. The scenario object in `roadworks.ts` shares its footprint with both controllers. Wide objects rotate the long capsule axis by 90 degrees. Scenery is solid only where collision geometry exists.
4. **Predict.** `driving-decisions.ts` projects relative velocity and box extents onto the driver axes. A crossing threat needs overlapping longitudinal and lateral time intervals within 2.5 seconds. The player rejects conflicts on another deck or beyond a curve that leaves the projected corridor. The forecast supplements current occupancy. A stopped pedestrian still blocks the path. Parallel sidewalk users outside the envelope do not. The overlay's time to contact is a closing-speed estimate along the path. It does not estimate collision probability.
5. **Negotiate.** `route-junctions.ts` matches the facing lane when a scene changes. Playback and ambient traffic use the same simulated signal clock. An amber approach stops when there is sufficient distance. Stop controls require 0.9 seconds of physics time at rest. Exit queues, occupied crossings, priority, time at a stop and stable actor IDs constrain admission. Shared claims serialize conflicting approaches. The route probe holds before a crosswalk if the full rig cannot clear it.
6. **Act.** For speed v, comfortable brake b and reaction time t the stopping estimate in metres is v·t + v²/(2b). Its inverse limits approach speed. The reaction buffer decreases at crawling speed. Grip scales with rain and snow. Heavy vehicles have lower comfortable deceleration. Ambient following combines a desired time gap, closing speed and an IDM acceleration term with a braking envelope. Normal changes ramp under acceleration limits. Urgent braking and a hard travel cap override comfort if a new obstacle appears too close.
7. **Verify and update.** At 60 physics steps per simulated second, ambient targets use a common set of neighborhoods. Candidate moves check bodies and mapped structures. A walker and car check contact in either update order. Reverse movement also checks the queue, player, trailer, pedestrians, scenery and buses. Player probes sample at most half a metre apart about 15 times per second. The controller limits travel between probes and checks the final pose. The rendering loop interpolates separately. Frame delays longer than the catch-up budget lose simulation time rather than applying one huge physics step.

## Recovering without removing traffic

The original screenshot alone cannot identify the waiting driver. Replays exposed several distinct cases.

- A short divided street could lose its second reservation before a slow truck cleared the first. Retain the paired claim for a bounded interval. If two vehicles already occupy opposite ends, only transfer to a stopped compatible through movement with lateral room, a clear exit and a satisfied signal or stop. Normal contact checks still apply.
- A driver across a turn can yield in reverse, with a following queue asked to leave clearance. After 1.5 seconds a walker blocked by the front half of a stopped car can request 1.5 to 3.6 m of retreat, depending on the distance to the bumper. Each reverse step checks that clearance increases or, beside the flat portion of the front half of the capsule, stays constant within rounding error while moving away and clear of the walker. A person behind the vehicle retains the rear buffer. The hold lasts at least five seconds and accounts for a longer manoeuvre at 0.65 m/s.
- Permanent mapped obstruction triggers one search per selected journey after half a second of persistent observations. The explicit roadworks scenario provides its location immediately. The simulator checks current alternatives first, then the local graph or one time-limited online request. Playback requires an unobstructed alternative with compatible scene coverage and a common travelled lane prefix sampled every five metres, including the current pose. It inverts the new profile at the current distance while preserving the vehicle and live population. A new journey cancels an outstanding search. A queue, signal, or pedestrian never triggers a route call. If no eligible path exists the original drive remains subject to its stop constraints.
- A pickup on an angled feeder could ask the queue to move, but the next vehicle reached the start of its segment and stopped. A stationary follower on a verified chain can now open space around a bend. Each step checks the immediately preceding lane, alignment, deck, joint continuity and clearance. A signal, stop, junction or unverified predecessor prevents reversing through the vertex.

## Performance and extension points

The ambient broad phase uses 40 m cells above 24 actors and caches each occupied cell's neighborhood for a physics step. Typical cost at bounded density is O(n + k) for n actors and k neighbor pairs, with O(n) grid and neighborhood storage. A crowded single cell still costs O(n²). Small populations use a direct scan. Player prediction scans the local population and sweeps candidate bodies along the path, O(n + s·m) for s probes and m nearby candidates, plus mapped collider queries. The spatial indexes for crossings and junctions are built on scene or route changes. The graph search uses O((V + E) log V) worst-case time and O(V) search storage on the expanded graph with consistent geographic heuristic. A segment exclusion is constant work per tested edge. No additional runtime dependency is required.

To add a hazard, supply its pose, deck relative to terrain, classification, dimensions in length/width/height order, velocity and rendered object. Refresh `SceneView.setHazards` after motion or rebasing since the ambient body list is a snapshot. Add a crossing test, a parallel non-conflict test, an elevated road test and a removal test. Check both vehicle controllers and turn the overlay off for performance comparisons.

## Model choices and limits

The staged approach follows the separation of concerns in [CARLA Traffic Manager](https://carla.readthedocs.io/en/0.9.12/adv_traffic_manager/) and [Apollo scenario configuration](https://apollo.baidu.com/docs/apollo/latest/public__road__planner__config_8pb_8txt_source.html). The existing [IDM](https://traffic-simulation.de/info/info_IDM.html) following term and lane-gap tests remain in place. Adding a second full car-following or lane-change controller would create competing commands. [SUMO safety](https://sumo.dlr.de/daily/userdoc/Simulation/Safety.html) informed separate comfortable and emergency handling. Compare [Autoware crosswalk planning](https://autowarefoundation.github.io/autoware_universe/pr-10046/planning/behavior_velocity_planner/autoware_behavior_velocity_crosswalk_module/) and [CommonRoad's drivability checker](https://commonroad.in.tum.de/docs/commonroad-drivability-checker/doxygen/html/index.html) for more detailed trajectory validation. Online exclusion uses the [Valhalla routing API](https://valhalla.github.io/valhalla/api/route/api-reference/).

The simulation has no dedicated cyclist population or emergency dispatch feed. Those classes can be supplied as scenario actors. A crossing cyclist is tested with an injected body. Observed buses do not accept control commands. There is no siren priority model, live protected-arrow feed, occlusion model, calibrated tyre model or arbitrary off-lane bypass. Signal phases and lane inference are approximate. Global detours are for the player's ordinary route playback. Ambient traffic uses local decisions. The scripted lead-stop test retains its own motion profile. A confirmed obstruction beyond a missed branch, a completely full exit or a blocked reverse path may still require waiting or manually choosing another route.

## Reproduction and evaluation

Use the existing local environment from [the setup guide](DEVELOPER_GUIDE.md). The headless benchmarks require the verified Ann Arbor archive and prepared Reality+ scene in the local web app's map data, a production server on loopback and the local test login. Use an unused port. Never benchmark a public server with this harness.

```sh
npm run build
npm run start --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3280
```

In another terminal, run one workload at a time for timings.

```sh
DRIVE_LOAD=1 npm run test:e2e --workspace=@sherpai/web -- --workers=1 driving-decisions.spec.ts
npm run test:e2e --workspace=@sherpai/web -- --workers=2 ambient-city.spec.ts realworld-motion.spec.ts realworld.spec.ts truck-routing.spec.ts realworld-offline.spec.ts
BENCH_LOCAL_ONLY=1 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/drive-check offline-clock
DRIVE_TRIALS=10 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/drive-check offline-interactions
DRIVE_SECONDS=155 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/drive-check offline-route
```

- **Clock check.** The [benchmark](../scripts/benchmark-driving.mjs) cycles through 1×, 2×, 4×, 8× and back to 1×. It checks elapsed simulation, traffic and signal time against controlled frames and verifies that vehicles and walkers moved. Yields may hold the route clock back. Use `OFFLINE_RADIUS=5000` for the larger saved scene. `BENCH_LOCAL_ONLY=1` blocks live inventory, external assets, routing, terrain and transit requests.
- **Interaction replay.** This executes the engine in the real browser at 1× with 60 Hz fixed steps, asking for up to 96 vehicles and 80 pedestrians. Each successive trip retains the live population and varies departure by (119 × trial) mod 660 ticks. Actor IDs and initial populations can vary with scene load timing. A trip fails after 60 consecutive seconds without route-clock progress or 400 total simulated seconds. The script measures player-to-ambient capsule overlap at each physics step and separately counts entries into the 25 cm buffer, including any contacts. Braking counts are transitions above 5 m/s², including speed-profile changes. They are not counts of crashes or necessarily emergency events. These metrics exclude ambient-to-ambient contacts, mapped walls and camera rendering. Output is written before assertions.
- **Render timing.** Run the ordinary offline route with default traffic. The existing benchmark records frame intervals, update and render times, available GPU timer queries, memory and draw calls. Compare the same view, weather, traffic and device. A second lap starts on arrival.
- **Scenario coverage.** The decision suite exercises an amber dilemma, a red approach, a blocked green exit, loaded and wet stopping envelopes, a pedestrian entering and remaining in the path, a departing pedestrian, a parallel sidewalk, crossing bike, merge, parked bus, grade separation, closure and one-way reversal, trapped walker at 5 FPS, paired boxes, a short connector, a mapped stop line and a pickup stopped one edge upstream. The existing suites add the Thompson turn, stop order, lane changes, truck restrictions, rapid playback, route windows, cache repair, pedestrian and bus recovery and wall contact. Check both online and offline because a scene rebase can change actor bindings.
- **Stop-line indexing.** A scene-local R-tree over ground-level crossing edges identifies near-side crossings within twelve metres of a controlled node. Project the lane against the crossing, include half its width and 0.3 m of clearance and propagate the offset to a short incoming link. Through drivers at angled junctions can ask a queue on the preceding segment for space. A retreat can retrace one known, aligned lane across a continuous shape vertex. It cannot use an unknown predecessor or cross a controlled junction.

## Local verification, December 13, 2026

The baseline was `82c6aeb`. That version already passed the 64 occupied Thompson turn placements (longest pause about 13 s), so these placements alone did not reproduce a permanent stop. Its route matcher omitted signal-only approaches. The new signal regression failed against the baseline. Stress testing while developing the changes exposed longer stalls away from the initial turn, including a pickup obstructing another driver's exit at an angled junction. Two East Liberty scene-window tests also stalled during development. Replays varied with the ambient population. The table records separate trials on the intermediate local production build at `27cb315`.

| Test in headless Chromium | Result | Longest continuous pause in simulation seconds |
| --- | ---: | ---: |
| Thompson turn, offline approach from rest, first 42 m | 128/128 cleared | 24.42 |
| Thompson turn, offline player already in the junction, first 42 m | 64/64 cleared | 12.93 |
| Thompson turn, online scene, first 84 m | 64/64 cleared | 16.57 |
| Dense offline preset, approximately 1,274 m per trip | 14/14 arrived | 24.67 |
| Offline roadworks, one replacement of the 1.27 km route by a 1.47 km route | 1/1 arrived | 14.15 |

The local turn harness injected two SUVs and two sedans on the mapped approaches. It varied the distances of the approaching SUVs from 0.8 to 6.4 metres in 0.8 m steps, selected opposing through or turn movements, and included a following sedan. The occupied case placed the player about 5.8 m into the route with a crossing claim. Failure meant no progress for 35 seconds or insufficient travel in 120 seconds. These are local controlled experiments. The checked-in regression suite uses smaller deterministic fixtures and the checked-in browser benchmark tests full journeys with the real simulation population.

The 14 dense runs recorded **0 player capsule contacts, 1 entry within 25 cm and 441 hard deceleration onsets** over approximately 17.8 km. That last count includes single-step changes in the speed profile. Frequent hard braking is a remaining comfort concern. The sample cannot rule out gridlock, clipping or unsafe interactions in other populations. No empirical collision rate for every pair of ambient vehicles, field traffic compliance or real vehicle performance is inferred from these results.

The next scene-window run exposed an intermittent failure on East Liberty. A pickup could enter on a late green and be held across the walk by a signal change. Walkers tried to enter on both sides, so the vehicle could neither advance nor retreat. The correction in `c7da4cc` checks the incoming phase on short links and the path across a signalized crossing before a pedestrian leaves the curb. A regression places a stationary pickup beyond the first six metres of the crossing and verifies the walker departs when the pickup clears.

The next stress batches exposed two further issues. One of 14 journeys stopped near 1,176 m behind the angled feeder. The stationary van test failed before `a8226f9` and passed afterward. In a 28-trip run on that revision only nine arrived. One delay exceeded 60 seconds near a signal at 1,147 m. A turning truck at about 193 m then blocked a queue that persisted through subsequent departures. An independent 14-trip run on the same build completed. At a 1.95 m median the truck had been steered toward the waiting lane too quickly. The regression now checks the lateral shift inside the connector and forward progress beyond it. The correction is in `eaed25e`.

Following the median change, 27 of 28 trips finished. At 1,176 m a van joining from an angled side street tapered to the centre of a two-way road. The opposing sedan and the van both needed the other to move. The simplified lane fixture measured 1.76 m of lateral separation before the fix. The new check requires more than 2.5 m throughout that exit and at least seven metres of forward progress. The change in `5294f4f` carries the receiving lane through the joint only for compatible single-lane directions on a short, shallow, uncontrolled approach. The tests also verify that online truck detour requests retain the loaded truck profile and reject invalid exclusion coordinates before calling the provider.

### Platoon timings

One headless Playwright worker, ten sedans per synthetic straight street, 20 m initial spacing, first vehicle stopped and followers at 11 m/s. Each run uses 420 ticks and excludes the first 60 ticks from timing. Times include the full ambient step. Setup, rendering, assertions, routing and the player are excluded.

| Vehicles | Baseline median ms | Baseline p95 ms | c7da4cc median ms | c7da4cc p95 ms |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 0.008 | 0.020 | 0.011 | 0.019 |
| 50 | 0.074 | 0.100 | 0.052 | 0.063 |
| 100 | 0.113 | 0.137 | 0.103 | 0.116 |
| 250 | 0.289 | 0.349 | 0.264 | 0.298 |
| 500 | 0.584 | 0.665 | 0.525 | 0.606 |
| 1,000 | 1.177 | 1.360 | 1.060 | 1.211 |

These are individual runs, sensitive to concurrent activity and runtime warmup. At 1,000 vehicles, mean bumper gap fell from 12.421 m to 12.312 m and minimum gap from 1.502 m to 1.187 m. Neither run had a negative gap. The number of follower-ticks below −5.01 m/s² rose from 0 to 100. The tighter clearance and occasional hard stop warrant further calibration. A thousand actors on separated streets is not equivalent to a thousand rendered actors in downtown traffic.

### Render comparison

Offline Reality+ in headless Chromium on an Apple M5 Pro, 1011 × 678 viewport, 155 seconds with the Munger to Hadley preset. Each row represents one time window.

| Build | Mean FPS | 1% low FPS | Mean / p95 frame ms | p95 update / render / GPU ms | Main thread busy | JS heap MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline 82c6aeb | 60.02 | 54.97 | 16.662 / 17.4 | 0.7 / 4.2 / 4.563 | 25.1% | 439 |
| Intermediate 27cb315 | 60.01 | 53.04 | 16.664 / 17.8 | 0.8 / 3.9 / 5.176 | 25.1% | 443 |

Neither sample had a frame interval above 33.5 ms. The first trip arrived after about 148 seconds on the baseline. The intermediate trip had covered 1,182 m at 150 seconds and had not reached the destination when measurement ended. The new behavior changes waits and therefore the visible scene. Concurrent browser checks during part of the intermediate run also limit comparison. These measurements indicate similar average frame rates with a lower 1% low in the second sample. GPU timer queries measure work duration and do not measure total GPU utilization.

### Integrated replay at 5294f4f

All 256 local intersection trials cleared again. The longest waits were 24.48 seconds from rest, 12.93 seconds when the player was already in the junction and 16.57 seconds online. The one offline roadworks trip used one detour and finished with a maximum wait of 14.15 seconds.

Across 28 successive dense offline trips on the same traffic population, **28 arrived**. The longest wait was 42.63 simulated seconds. The player recorded zero capsule overlaps with traffic, four entries into the 25 cm buffer and 970 hard deceleration onsets in roughly 35.7 km. A near approach or harsh speed change still warrants attention. These results concern this sample and the indicated player metrics only. The harness collected additional diagnostic state on failed trials during development. The earlier delay at 1,147 m was not isolated to a single cause and did not recur in this batch.

The full local browser suite on the preceding median change passed 265 tests with nine optional integration tests skipped. After the shallow-merge adjustment the 14 decision regressions passed, as did strict web lint, TypeScript, 20 Node tests, the production build and npm audit. Use the repository CI run for the exact merged revision to check the complete browser suite. The live routing provider was not used to verify an actual road closure. The online test inspects outgoing costing and exclusion parameters against a controlled provider response.

### South Division crossing

The East Liberty solo test at 8× stopped for 105 simulated seconds at South Division after the shallow-merge change. A closer replay identified a walker beside the front half of a car with another car queued immediately behind it. The strict increase in clearance required by the previous controller was impossible until the nose passed the pedestrian. The new fixture checks both pedestrian and rear bumper clearance throughout the manoeuvre. The first change held a shorter retreat too long in the earlier 5 FPS curb test. Scaling the wait with the distance fixed the regression. Both cases pass alongside the other 13 decision tests at `2d4f844`.

### Linked junctions and streamed traffic

A fresh batch at `2d4f844` finished 26 of 28 trips. There were two waits above the 60-second limit. At 213 m a player turning across a 1.95 m median had a claim on only one of the two junctions. At 1,065 m an approach could repeatedly win a claim it could not use while the far side was occupied. The first 28-trip batch after `8a195b6` finished 28 of 28 with a maximum wait of 37.13 seconds, zero measured player capsule contacts, three entries into the 25 cm buffer and 862 hard deceleration onsets. Traffic populations varied, so the difference in completion rates is descriptive.

- The player checks directly connected uncontrolled ground-level links shorter than the 3.2 m clearance before taking either claim. An existing owner or higher-ranked contender can hold the request. Drivers already inside still need to clear. An ambient driver behind the line cannot win a bid that would immediately be surrendered to an occupied far junction.
- At a streamed scene boundary, retained cars used to lose their active intersection claims. An East Liberty lead-stop run stalled at 8× near such a boundary. The screenshot alone cannot establish which car had priority. The handoff test reproduced the lost claim by moving a local origin 30 m and checking occupancy on both sides. At `e663539` the simulation transforms active crossing points and yielding coordinates. It keeps claims only for retained drivers or the present player at a matched junction. Queued traffic bids again. This adds a linear pass over the retained actors and reservations only when the scene changes.

### Right turns and final traffic checks

A streamed lead-stop run on the build before the handoff correction also stalled near −83.74606 longitude. At `e663539` both East Liberty tests passed in a suite with 270 passes and nine skips, while the offline stress run finished 27 of 28 trips. The last trip exposed a right-turning pickup beside an opposing queue at 1,176 m. The fixture checks the lane continuously during the turn. The earlier path fell below 1.4 m from the centreline. At `3ce59dd` compatible right turns use a curve between the actual lane offsets on unsignalized junctions with at least three metres available on each side. A stationary opposing vehicle asked to back up can request room from the rest of its queue, subject to the same clearance checks. All 19 decision tests passed.

| Local production check on 3ce59dd | Completed | Maximum continuous wait, simulation seconds |
| --- | ---: | ---: |
| Thompson and East Madison, offline from rest | 128/128 | 28.78 |
| Same turn, player already inside | 64/64 | 9.20 |
| Same turn, online mode | 64/64 | 19.63 |
| Full dense Munger to Hadley route | 28/28 | 27.50 |
| Road closure detour | 1/1 | 10.50 |

Across those 28 full trips the harness recorded zero player capsule contacts, zero entries into the 25 cm buffer and 924 hard deceleration onsets. The latter metric includes profile transitions and calls for further work on smoothness. The single slowest trial from rest took longer to clear than the earlier sample. Do not treat these results as a guarantee for another traffic population. Keep the 60-second stress threshold and the two-cycle scene-window check when extending the controller.
