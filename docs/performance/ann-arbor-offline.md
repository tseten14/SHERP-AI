# Ann Arbor offline performance

Measurements compare revision `71d95ed` with the optimized code on the same Apple M5 Pro with 24 GiB of unified memory, macOS Darwin 25.6.0, and Node v26.0.0 arm64.

## Street routing

The test reads the same ordered, filtered street rows from the laptop’s Ann Arbor archive. It uses 17,741 streets and 95,605 graph vertices. Each route has 120 samples per implementation after warm-up. Their execution order alternates. Coordinates, route points, offsets, maneuver text, distance, and duration must agree exactly. An additional 80 city-wide pairs yielded 70 matching routes and 10 matching errors.

| Route                    | Distance | p50 before → after | p95 before → after | p99 before → after |
| ------------------------ | -------: | -----------------: | -----------------: | -----------------: |
| Liberty to State         | 1.107 km |   1.191 → 0.267 ms |   2.043 → 0.605 ms |   3.106 → 1.295 ms |
| Downtown to North Campus | 3.723 km |   3.480 → 1.594 ms |   5.077 → 2.334 ms |   5.730 → 2.949 ms |
| Stadium to North Campus  | 5.327 km |   9.355 → 5.274 ms |  12.083 → 6.758 ms |  12.608 → 7.604 ms |
| West side to Downtown    | 4.573 km |   1.476 → 0.400 ms |   2.537 → 0.708 ms |   3.571 → 0.858 ms |
| West side                | 1.713 km |   1.004 → 0.102 ms |   1.603 → 0.222 ms |   3.386 → 0.350 ms |

Construction p50 was 80.436 → 85.937 ms across 25 samples. Median retained JavaScript heap for an additional graph after forced garbage collection was 30.081 → 31.590 MiB across three samples.

The old snap operation scanned all vertices for each endpoint. A coordinate grid now selects nearby candidates before applying the same 125 m distance check in a WGS84 local projection. A snap inspects the candidates in a bounded set of cells. Its worst case remains linear when all vertices occupy those cells. A* previously scanned its entire frontier for the lowest score on every expansion. An indexed binary heap reduces picking or updating a candidate to logarithmic time in frontier size. Route initialization still fills arrays proportional to the number of vertices. The grid indexes each vertex once and the original insertion order still decides ties.

From the repository root, prepare the archive with `npm run build` if it is missing. Run the benchmark with the repository dependencies installed.

```sh
node --expose-gc docs/performance/offline-routing.mjs 71d95ed
```

## Downloaded 2 km scene

The decoder was timed in a fresh process for each trial. Three baseline and three updated trials alternated on the same saved 65,824,934-byte gzip archive. The timer includes disk reads, gzip decoding, metadata parsing and conversion, typed-array hydration, and geometry validation.

| Metric                              |              Before |               After |
| ----------------------------------- | ------------------: | ------------------: |
| Median decode time                  |          2,635.6 ms |          1,047.3 ms |
| Decode time range                   |  2,586.8–2,649.8 ms |  1,023.4–1,175.7 ms |
| Median peak process resident memory |         1,984.6 MiB |         1,095.3 MiB |
| Peak process resident memory range  | 1,981.8–1,985.2 MiB | 1,094.8–1,095.3 MiB |
| Final typed arrays                  |   227,507,142 bytes |   227,507,142 bytes |

The old decoder held the entire decompressed scene and copied the geometry ranges into typed arrays. The new decoder reads the 119,182,948-byte metadata block, parses it, and streams the remaining bytes into their destination buffers. The buffers retain their layout for transferable worker messages. The archive format and revision stay compatible with the downloaded pack. The measured process does not include browser rendering, WebGL uploads, or GPU memory.

The real archive held 5,662 meshes, 10,823 roads, 56,218 scene objects, and 2,348 traffic junctions in both implementations. The decoded metadata and total typed-array content also agreed by SHA-256 in all six trials. The decoder rejects truncated geometry, extra decompressed data, and incomplete gzip files. Offline scene cancellation preserves a valid cached pack.

The scene benchmark uses the existing laptop download at `apps/web/map-data/ann-arbor-reality-plus-2km.scene.gz`. Run each command in a fresh process and compare the hashes before comparing timing.

```sh
node docs/performance/offline-detail.mjs 71d95ed
node docs/performance/offline-detail.mjs
```

## Restoring crossing controls and respecting turn restrictions

The legacy `detail2` scene stores OSM way identifiers but omits explicit pedestrian signal controls. The worker restores missing controls in memory from [the matching derived table](../../apps/web/src/features/realworld/legacy-crossings.json). The lookup only applies to that revision and skips layouts with controls already bound. Its source is the 2026-11-23 OSM snapshot, © OpenStreetMap contributors under ODbL. On an extracted copy of the original city archive, run the following check from the repository root.

```sh
node apps/web/scripts/legacy-crossings.mjs --check
```

The script checks the archive SHA-256 and reads the original zoom-16 way tags. The 21,380-byte table covers 2,075 citywide ways. The laptop scene matched 763 distinct ways across 775 road records. Of 1,738 ground-level directed walking edges with explicit controls, 454 had missed a signal and four had a spurious signal. After hydration both the edge list and the per-junction adjacency lists had zero mismatches. The lookup took 1.20 ms in one local sample. The scene file and GPU buffers stay unchanged. These are mapped crossing controls. Phase timing is simulated.

The street endpoint now includes optional way IDs only for streets referenced by the [turn restriction snapshot](../ambient-traffic/sources.md). This changes the street digest and automatically refreshes the small routing cache. The planner splits an affected junction into distinct arrival states so that a short path facing a prohibited turn cannot suppress a longer legal approach. The spatial index still holds 95,605 physical vertices. With S extra arrival states, route initialization uses O(V + S) array space and the frontier retains logarithmic operations. The earlier 85-route parity benchmark measures the heap and grid optimization with the same unrestricted three-field rows on both sides.

The saved street regression uses the southbound Washtenaw approach at Geddes Avenue. The old route crossed the prohibited left turn in 25.8 m. The corrected route takes 212.0 m between the same endpoints. Originating or ending at the junction remains possible. The Munger-to-Hadley route stayed at 1.270 km. The updated local pack completed playback on the M5 Pro with no live-map requests, late asset loads, page errors or WebGL errors. Conditional and multi-way restrictions, live closures and truck clearance remain outside the local car planner.

To measure the incremental cost of turn restrictions, use the following command. The comparison revision predates support for turn rules. Both implementations receive the same ordered rows with optional way IDs. The benchmark checks the prohibited shortcut separately and retains the original unrestricted parity checks.

```sh
node --expose-gc docs/performance/offline-routing.mjs 76dbf55 --turns
```

With restrictions enabled, the five timed journeys still matched exactly over 17,741 streets. Graph construction took 67.613 → 69.009 ms at p50 and retained graph heap was 31.588 → 31.636 MiB. The five route medians changed by less than 0.3 ms each across 120 alternating samples per implementation. These local measurements include other browser workloads and do not establish a speed improvement from turn restrictions.

Blocking access to browser Cache Storage can prevent even opening a named cache. With this condition reproduced on the laptop, the 3D view previously loaded but the routing button remained disabled. The planner now reads and verifies the local street payload without requiring browser storage. This still needs a running local server and an intact local archive.
