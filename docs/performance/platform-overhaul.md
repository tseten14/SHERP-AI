# SherpAI engineering baseline and verification

The comparison starts at main commit `71d95ed`. The baseline was built in a detached checkout and the candidate in a separate tree. Both used the same Ann Arbor archive and the same saved Reality+ pack. The MacBook M5 Pro had 24 GB of unified memory. Web builds used Node 26.0.0, npm 11.12.1 and Next.js 16.4.6. Local browser and API timings reflect this laptop and loopback network.

## Measured results

| Workload                                      |     Before |  Candidate | Measurement                                                                                                                                                                        |
| --------------------------------------------- | ---------: | ---------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Saved Reality+ decode                         |   2,636 ms |   1,047 ms | Median of three alternating fresh-process runs using the same 65,824,934-byte scene. Scene metadata and geometry digests matched.                                                  |
| Peak process RSS while decoding               |  1,985 MiB |  1,095 MiB | Median of the same isolated Node.js runs. This includes runtime and validation overhead.                                                                                           |
| Offline routing, Stadium to North Campus      |   8.523 ms |   4.764 ms | Median of 120 runs for the route on the real Ann Arbor street graph. All 85 route and error comparisons matched.                                                                   |
| Archive-backed scene, 500 m                   |  172.25 ms |  153.45 ms | Median of 24 warm local HTTP requests.                                                                                                                                             |
| Archive-backed adjacent 500 m windows         |  190.37 ms |  168.31 ms | Median of 12 consecutive nearby windows.                                                                                                                                           |
| GeoData version comparison, 2,000 roads       | 110.143 ms |  23.244 ms | Median of 60 calls on disposable PostGIS with 20 changed records.                                                                                                                  |
| GeoData warm validation, 2,000 rows           | 147.124 ms | 131.602 ms | Median of 12 Spark calls.                                                                                                                                                          |
| MapDiff submit with 50,000 retained jobs      |   6.137 ms |   0.699 ms | Median of the queue submit trial using SQLite and a controlled retention fixture.                                                                                                  |
| Ann Arbor staging when release already exists |    3.868 s |    0.140 s | Same 93.9 MB source archive and release manifest. SQL row checksums matched for 109,142 buildings, roads and points of interest. The candidate skipped an 81.4 MB GDAL extraction. |
| Thermal image reference evaluation            |  138.87 ms |   10.31 ms | Warm CPU median using installed trained weights and the same reference. The PNG digest and all three image metrics matched.                                                        |

Routing spends one additional 5.5 ms building the graph and retains 1.5 MiB more heap in the measured setup. It replaces repeated full vertex scans with a local spatial search and uses an indexed priority queue to update the A* frontier. Cold Spark startup was 5.68 to 5.81 seconds. Warm ThermalGen prediction on CPU was 111.76 to 117.34 ms in the measured run. With installed weights on Apple Metal, the candidate achieved 11.10 ms median warm prediction and 6.24 ms median evaluation. [Offline methods and rerun commands](ann-arbor-offline.md) · [GeoData query plans](../GEODATA_ENGINE.md) · [Thermal setup](../../products/thermalpredict-ai/README.md)

For a frontier of size F, offline A* now selects or updates a candidate in O(log F) time. The previous selection scanned all F pending entries. Spatial snapping still checks every candidate in the selected cells and can fall back to a dense-graph linear scan in the worst case. Memory for the queue and lookup remains O(F), plus the O(V) vertex grid.

The GeoData SQL plan shares one materialized join, and exact geometry matches skip directional comparisons. The plan showed 1,980 costly comparison subplan loops per query before and zero for the exact-line cases after. The MapDiff queue narrows expiry work to terminal jobs through a partial index and performs idle reads without an immediate write transaction. [GeoData comparison](../GEODATA_ENGINE.md) · [MapDiff queue](../MAPDIFF_AI.md)

## Local web and HTTP

The page trial used seven cold browser contexts per route, with authenticated storage state for studio pages. Median LCP in milliseconds was 44 to 48 at Home, 24 to 24 at Login, 36 to 36 at Work and 24 to 28 at Capabilities. Observed layout shift was zero. The loaded compressed JavaScript stayed at 146,121 bytes for the three studio pages and 147,008 bytes for Login.

A separate headless Lighthouse 13.8 lab run scored Home, Login, Work and Capabilities 100 for performance, accessibility and best practices on both builds. LCP ranged from 0.757 to 1.578 seconds on the original and 0.756 to 1.578 seconds on the candidate. CLS was zero. These are controlled loopback measurements. Field INP and user percentiles remain unmeasured.

A cold production build took 7.48 seconds before and 7.91 seconds after. Measured process peak RSS changed from 1.54 GB to 1.42 GB. Both compiled all 46 reported static pages. The warmed incremental candidate build took 3.02 seconds and uses a different cache state.

| Archive API on loopback | Original p50 / p95 / p99, ms | Candidate p50 / p95 / p99, ms |
| ----------------------- | ---------------------------- | ----------------------------- |
| City catalog            | 4.44 / 12.54 / 19.61         | 4.73 / 7.77 / 8.66            |
| City text search        | 29.95 / 61.90 / 73.07        | 30.52 / 73.42 / 109.12        |
| City vector tile        | 4.22 / 8.16 / 9.80           | 4.32 / 8.19 / 8.85            |
| 500 m scene             | 172.25 / 217.35 / 281.62     | 153.45 / 172.80 / 188.16      |
| 2 km scene              | 977.06 / 1,143.23 / 1,357.62 | 978.79 / 1,176.67 / 1,278.40  |
| Adjacent 500 m scenes   | 190.37 / 251.49 / 251.49     | 168.31 / 237.73 / 237.73      |

Every response sequence matched its original byte count and SHA-256. The scene cache retains an estimated working set per opened archive and skips new entries for large scans to preserve frequently reused local windows. It avoids repeated decompression, geometry decoding and bounding box computation. PostGIS updates still use the live query path. The HTTP sample ran while other local tests were active. The untouched catalog, search and tile measurements show the variability of the setup. With only 12 nearby windows the two upper percentiles are the sample maximum.

Start each production build on its own loopback port with a test account and its own temporary SQLite file. Run the same workload against both builds. The script prints JSON lines containing response digests and latency or browser metrics. Keep the environment variables for the local account private.

```sh
PLATFORM_PROBE_ORIGIN=http://127.0.0.1:3222 node scripts/benchmark-studio.mjs api
PLATFORM_PROBE_ORIGIN=http://127.0.0.1:3222 node scripts/benchmark-studio.mjs pages
PLATFORM_PROBE_ORIGIN=http://127.0.0.1:3222 PLATFORM_SOAK_MINUTES=60 node scripts/benchmark-studio.mjs soak
```

The soak command runs headless Chromium with Apple Metal arguments and the verified local Reality+ pack. Each cycle starts an offline route, samples 20 seconds of animation frames, then opens Settings and records collected browser heap. This measures repeated use and release of the scene. The original build completed a 60-minute soak with zero page or WebGL errors and sampled 60 FPS. Most post-collection heap readings stayed near 221 MB. Use the runtime render diagnostics when investigating per-frame GPU costs or other machines.

## Coverage and release boundaries

- Baseline web verification ran lint, unit tests, a clean production build and the full headless suite. Playwright reported 191 passed, 9 skipped and 6 failures. The failures isolated older assertions around lane paint and parking, a race between Online inspection and the offline network assertions, one test timeout during a long UI sequence, and two real traffic standstills on East Liberty.
- The dedicated driving regressions check static lane markings, parking clearances, crossing priority, a forward obstruction and recovery, and overlap prevention when the world changes local origin. The offline test runs to arrival with live endpoints blocked, damages both browser caches, and verifies recovery from local data.
- The November 23 Ann Arbor snapshot lacks a drivable segment of North University Avenue that opened on December 4. The online Munger-to-Hadley route from the live provider crossed about 300 m of this unmapped corridor. The planner now selects the 1.305 km mapped alternate via South University and Church. An R-tree checks local road widths and permitted direction. With 3,564 roads from the 2 km archive, the initial index build and failed-route check took 7.38 ms. Warm median checks took 0.09 ms for that route and 0.15 ms for the alternate over 60 repetitions. [City of Ann Arbor project update](https://engage.a2gov.org/northu-thy)
- Headless Metal runs completed the 643 m East Liberty route with both solo and scripted lead-stop traffic. Repeated runs also reproduced standstills at normal ambient density. On a 9.5 m link, two narrow service drives caused the opposing through-lanes to converge even though ambient vehicles could not take those turns. Lane joints now follow the same connector rules as the ambient traffic graph. A deterministic opposing-pickup regression checks clearance in newly built and previously downloaded layouts. Updating joints in the existing 2 km pack took 13.56 ms in one local Node sample.
- Repeat runs logged a gridlock at Fifth Avenue and a turn blocked at South Division. A vehicle that enters a junction now holds its reservation until its rear clears, and vehicles approaching short final segments apply the junction's stop buffer on the preceding lane. The buffer also holds vehicles at a downstream red light when the junction has no current reservation. Regression tests cover stopped crossing vehicles, short approaches and retention of swept-body contact checks.
- The Thompson Street signal was also being applied to a second vertex at a crosswalk 7.7 m away. Vehicle signals now bind to the nearest eligible road node while pedestrian crossing controls retain their own matching. The test covers both newly built scenes and existing downloaded layouts.
- The saved campus route reproduced opposing vehicles converging at the South University and East University T-junction. Vehicles with matching approach and receiving lanes now retain their lanes into the junction. Left turns wait for nearby oncoming through traffic to complete its stop and clear the junction. The mapped stop control and swept collision checks remain in effect. Replays from the saved scene's measured stop positions cleared the junction in 7.28 simulated seconds for two through vehicles and 8.33 seconds for a through vehicle and a left turn.
- Pedestrians already crossing Fifth Avenue could be held by a stopped car's nose while the driver yielded to them. Pedestrians now take a small step within the mapped crossing if nearby bodies and structures leave space, with an outer path available when pedestrians approach in opposite directions. The captured queue cleared in 9.72 simulated seconds and the two-way replay cleared in 9.47 seconds. Both preserved positive body clearance.
- A full Reality+ run with the laptop's actual 2 km pack reached the campus destination using Metal on the M5 Pro. It recovered the corrupted browser copy, completed the route, and logged zero live-map requests, late visual asset requests, page exceptions, or WebGL errors during playback.
- Signed-in Chromium and WebKit mobile smoke checks covered Home, Settings, GeoData, MapDiff and the offline driving canvas at 390 CSS pixels. Both found zero horizontal overflow and page exceptions. The reported axe checks found no violations on Home and Settings under the selected WCAG A/AA rules.
- The Real Estate phone test uses controlled tile metadata to exercise actual map attribution. Its explicit underline check failed with the original stylesheet and passed after the fix. Hosted axe reported the attribution issue on the prior build. [GitHub Actions baseline](https://github.com/tseten14/SHERP-AI/actions/runs/49086018022)
- Disposable integration verified GeoData on PostGIS and Spark, MapDiff queue contracts, actual locally installed MapDiff and ThermalGen weights, MongoDB contacts CRUD, CV Scan and A2 backend logic, the Ann Arbor data pipeline, and the NDC reference API. The optional verified TbV dataset test requires separate licensed inputs.
- The npm security audit found no high or critical findings across the checked lockfiles. NDC still has moderate development findings. The clean GeoData and MapDiff resolution had zero OSV matches. Production session persistence, older research environments and hosted third-party authorization require deployment-specific evidence. [Security evidence and release assumptions](../../SECURITY.md)

Field Web Vitals, customer GPU workloads, hosted service latency, production PostGIS plans and hosted deployment authorization require access to those environments. The local numbers support change comparison and reproduction.
