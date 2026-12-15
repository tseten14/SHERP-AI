# Ann Arbor Real Estate Explorer QA

## Apartment walkthroughs · December 13, 2026

The local city snapshot contained 39,275 address points, 35,113 footprints and 32,367 parcels. Matching by parcel key, residential use and point containment yielded 3,429 buildings with 11,988 address records. The local check resolved each record through the property lookup and verified the selected footprint. An address count does not indicate the number of apartments available or listed.

With optional neighborhood layers disabled, 3,427 matched footprints supported at least one furnished studio or one-bedroom example. Two used the whole-floor walkthrough. The check sampled an interior 9 × 9 grid in each of 10,217 layout alternatives against the outer walls and any courtyards. A 10 cm flood fill found a route to all 576 room destinations across 144 sampled dimension groups. These checks cover simulated geometry. They cannot establish the actual floor plan of a residence.

The focused browser checks use isolated fixtures to exercise duplicate-address grouping, sale authorization, front entrance, layout changes, switching addresses, keyboard and touch movement, and a return to the map. A production CSS ordering issue could collapse the map container. The regression check compares the map canvas height to its parent before testing pointer selection. A separate local headless check opened a downtown pin, switched addresses in a Northbury building and inspected the furnished layouts.

## Earlier functional coverage

The repository-wide Playwright regression run passed 168 checks in 4.1 minutes. One CV Scan Satellite test was skipped because the local companion gateway was outside the production test server. The focused Real Estate suite passed all six checks after the final aerial-loading and market-label refinements. The production build and TypeScript check passed. The web lint run reported zero errors and 21 warnings in existing files.

The production-build Chromium checks sign in, open the Real Estate workspace from Explore Map, switch map modes, search, filter, toggle zoning, select and orbit a property, save records, compare and reopen shared links. With controlled provider data, they exercise market charts and markers, the panorama and room hotspot, documented unit selection, floor-plan loading, walking-direction handoff, and enquiry confirmation. The phone viewport verifies that the map and property sheet fit at 390 px, and the desktop and phone views run targeted Axe accessibility checks. The test server injects synthetic provider fixtures and an isolated enquiry store. The default workspace serves actual city records.

## Geospatial verification

- Live search matched 301 E Huron Street to the Ann Arbor Municipal Center and parcel `090929114007`. The parcel panel displayed 87,120 sq ft and a city-reported range of 5.5–25.9 m across associated footprints. [City GIS and mapping resources](https://www.a2gov.org/services/gis-maps-and-resources/)
- The contract tests checked source coordinates, polygon linkage, parcel selection for a vacant record, independent overlay data, the conversion of 30 ft to 9.1 m, and the null height for a footprint without a verified value. The city importer rejected reversed coordinate order, an open polygon ring and explicit EPSG:3857 metadata. SQLite integrity and RTree checks passed for all 80,275 features in the bulk snapshot.
- PySpark ingested real samples from eight city feeds and built a five-feed indexed snapshot using 80,275 published addresses, footprints, zoning, historic districts and land-use features. The separate listing import wrote one synthetic authorized listing and two historical sales. A repeated sale ID for the same source was rejected and the previously published manifest was preserved. [Source and coverage register](DATA_SOURCES.md)

## Performance

Local production build, headless Chromium, Apple M5 Pro via ANGLE Metal, 1440 × 940 desktop viewport. Timings are a single live-service capture and vary with endpoint/cache latency. The ready markers record when controls and the first result list can be used. The orbit reading uses page animation-frame pacing as a proxy for perceived smoothness. JS heap excludes process and GPU allocation.

| Measurement                                    |                                    Result |
| ---------------------------------------------- | ----------------------------------------: |
| HTML parsed                                    |                                     24 ms |
| Map ready                                      |                                    858 ms |
| First interactive result list, 82 city records |                                    859 ms |
| Address search                                 |                                    128 ms |
| Selected-property detail                       |                                    821 ms |
| Property orbit, 755 × 831 map                  | 60.0 frames/s, 16.8 ms p95 frame interval |
| Browser JS heap after orbit                    |                                  60.9 MiB |
| Five-feed PySpark snapshot                     |                          5.42 s, 44.7 MiB |

A separate local browser check loaded the existing 1.27 MiB aerial image on switching to Aerial. The automated click and full response took 821 ms, including browser interaction overhead. The tour checks loaded fixture imagery and a panorama through the same-origin media path. A representative production asset-load time and sustained mobile GPU performance require authorized imagery and testing on a physical phone.

## Security and reliability

Guest property and history reads and enquiry writes were rejected. Contract tests covered malformed IDs and bounds, special-character search input, unauthenticated access, a foreign request origin, invalid and oversized forms, disallowed media URLs, an unauthorized listing and transaction, duplicate transaction handling, and exclusion of owner-style source fields. Six concurrent enquiry submissions from one signed-in test account yielded five stored enquiries and one rate-limit response. Each success exposed only a reference. A public upload endpoint is absent. Operators stage reviewed image types and supply an approved manifest, either of which can be declined by the import boundary.

The QA run found a redundant mobile landmark, a slow live address lookup, and addressless records preceding properties with addresses. The view now has a single page landmark, the lookup uses a bounded city prefix search, and the default list prioritizes records with addresses. A live browser check found an invalid zoom expression that suppressed the marker layer. The expression was fixed, a desktop browser test now hovers and clicks a map marker, and the final live run had no page or map-style errors. Addresses, parcels and buildings with ambiguous relationships retain unavailable fields.

## Remaining data and deployment limits

The default install has no authorized market feed, transaction history, property photos, floor plans, recorded tours or permit feed. The context panel shows mapped transit stops. Timetabled transit routing requires an authorized feed and router support. A private persistent store must be configured to accept real enquiries. Local SQLite is intended for a single writer host. The aerial image is a dated central-city crop. Review the [source and coverage register](DATA_SOURCES.md) before changing the coverage or redistribution model.

## Cinematic viewer measurements, 15 December 2026

Apple M5 Pro, 24 GiB unified memory, macOS, Node 26, production Next build, headless Chromium. Browser automation used the existing isolated synthetic provider. No test offers or derived assets ship in the catalog.

### Camera comparison

Each pass started over downtown at zoom 15.3, pitch 49°, in a 1280 × 800 browser. After warming the view, a 40° bearing change over 3.5 seconds measured intervals between MapLibre render events. Chromium reported ANGLE Metal on Apple M5 Pro. The two workspace layouts produce different canvas sizes. Explore used its own data and the property layer used the small QA fixture.

| Pass | Canvas | Render events | Median interval | 95th percentile |
| --- | --- | ---: | ---: | ---: |
| Explore | 1280 × 758 | 211 | 16.6 ms | 18.0 ms |
| Real Estate | 938 × 691 | 211 | 16.7 ms | 18.2 ms |
| Real Estate after submitting DA3 job | 938 × 691 | 211 | 16.7 ms | 17.9 ms |

One warm motion per case, with other tests running. This checks responsiveness during job startup. It does not isolate the model forward pass, prove dense-city throughput or measure native presentation times. The first software-rendered run under concurrent load produced only 3–6 render events per move. Hardware acceleration matters. Repeat with a populated authorized city snapshot and equal canvas sizes before drawing production comparisons.

### Local generation

The input was the repository's [campus texture atlas](../../apps/web/public/realworld/capture/campus-facades-license.txt) for pipeline QA only. Its rectified surfaces are unsuitable for validating physical room geometry.

* DA3-BASE on MPS, fine quality, landscape side glide, 504 processing resolution. A four-second 1280 × 720 H.264 clip decoded to 96 frames at 24 fps. The first generation without point export took 5.75 seconds. A repeat with PLY export took 8.80 seconds including Python startup and encoding, 0.65 seconds for the inference call, 2.58 GB peak process footprint from macOS time -l, and 1.58 GB driver allocation sampled after prediction. The depth map produced 31,752 relative points.
* Of 300 Shi–Tomasi corners outside the disclosure strip, Lucas–Kanade tracked 299 from first to last frame. A single RANSAC homography with a 3 px threshold retained 226. Median residual was 1.13 px and p90 was 10.35 px. Parallax and the atlas invalidate a single-plane assumption. This is a drift diagnostic, not proof of architectural consistency.
* The authenticated endpoint returned 202 on submission, 206 for bytes 0–31 of the video, 200 with the same job ID for a cache hit, and cancelled a second job. A separate completed run returned 595,586 video bytes, 113,143 depth bytes and 792,316 PLY bytes. The worker also passed four offline projection and encoding tests.
* Wan 2.2 TI2V 5B Diffusers, revision `b8fff7315c768468a5333511427288870b2e9635`, same atlas, Preview push-in, original light, 12 steps, guidance 4.5, seed 42. The completed run took 810.86 seconds wall time including 663 seconds denoising. Peak process footprint was 11.28 GB per macOS time -l. This excludes other applications and is distinct from peak GPU allocation. The H.264 clip decoded to 24 frames, 384 × 224 at 12 fps. Of 300 corners, 291 tracked and 168 were inliers. Median residual was 2.12 px and p90 was 21.41 px. Frames at 0.01, 0.65, 1.30 and 1.96 seconds showed softening and displacement around windows and horizontal seams. The different moves, resolutions and durations preclude a controlled ranking. Keep Wan experimental and review every generated concept against its source. Prefer DA3 for a small camera move.
* The first Wan trial with Metal text encoding was stopped after 180 seconds and a 13.91 GB peak footprint under system memory pressure. A second trial using CPU text encoding and layer offload finished denoising but reached the 4.97 GiB Metal limit in VAE decoding. Moving that decoder to CPU succeeded with the same Metal cap. Longer and higher-resolution Wan jobs have not been validated.
* The official comfy-mcp 0.13.0 stdio server initialized with the Python MCP 2.3.0 client, exposed run_workflow, job and fetch_outputs with the expected arguments, and rejected an empty job ID. No licensed local ComfyUI graph was installed. LTX-2.3 Q4, LTX-2.5 and HunyuanVideo 1.5 have no inference, timing, memory or fidelity results here. These optional backends remain disabled without explicit local configuration. See [model and license review](LOCAL_VISUALIZATION.md).

### Regression checks

On the feature branch at b1e0eff the full headless production suite ran with the CI analysis flag enabled, a single worker and ANGLE Metal. It passed 339 checks in 7.4 minutes, including all 18 Real Estate cases. Eleven were skipped. Four require a disposable GeoData cluster, five require mapping services and oracle fixtures and two require the local CV companion gateway. The earlier software run with analysis disabled failed eleven checks across the property viewer, Driving and companion navigation. The corrected full run covered each of those cases.

After incorporating the upstream 320 px header correction from 1ee83f4, a separate production build passed 29 checks covering Real Estate, chat, shared workspace layout and the driving header. Repeating the warm comparison returned median intervals of 16.7 ms for all three passes, with p95 of 17.4 ms, 17.6 ms and 17.5 ms respectively. The Studio opened the cached video at both desktop and phone widths. The video, depth and PLY endpoints all returned 200 after completion.

A temporary compatibility build also included the homepage, sign-in and proxy changes from 744421a. All 47 focused property, layout, site and sign-in checks passed.

The web build, lint with zero warnings allowed, TypeScript, documentation check, 33 Node tests, the account-outage test and the 2,075-crossing archive check passed. Seven depth utility tests, four renderer tests and three offline workflow adapter tests passed. The adapter tests simulate the graph executor.

To repeat the motion diagnostic, run `python data-pipeline/real-estate/measure_video.py /path/to/concept.mp4` in the worker environment. It decodes the clip, masks out the bottom 22 pixels containing the disclosure and compares the first and last frame. Low residuals can also occur when the camera barely moves. Inspect actual wall edges and openings throughout playback.
