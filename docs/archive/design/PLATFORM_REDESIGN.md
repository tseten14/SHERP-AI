# SherpAI interface engineering report

December 2026 · `feature/sherp-ai-platform-redesign` · base `ffec018`

## Decisions

The platform had a common header but different conventions for tool discovery, panels, status and data selection. The redesign gives the map or the working dataset the largest area. The studio opens with a browsable tool index beside a survey preview. The same directory powers the workspace switcher. A visitor can type a task such as “measure” or “etl”, use the arrow keys and Enter, then press Escape to return focus. Command or Control + K opens search in the studio shell. An iframe owns keyboard input while focus is inside it.

Use `packages/tokens/src/styles.css` as the source for ink, raised surfaces, lines, muted text, teal selection, amber attention, semantic states, spacing and motion. Use system sans for controls and SF Mono or a system monospace fallback for measurements. Controls use 5 px corners, panels 7 px. Prefer an inline row or rule to nested cards. Keep plot colors and change classification distinct from action colors. Companion builds consume the common tokens, with a synchronized vendor copy for NDC. Check both themes where supported.

Prefer short feedback and 190 ms panel transitions. The theme change avoids taking a transition snapshot over WebGL. Respect reduced motion and keep the frame loop independent of panel feedback. Use actual processing steps and keep existing results available when a service fails. Expose retries and data provenance. The existing geographic provider stays local to the workspace. A saved Explore view lasts for the live pane. Private uploads, credentials and incompatible layer stacks do not transfer across apps.

### Reference decisions

- Task lookup and keyboard focus draw on [GitHub's palette](https://docs.github.com/en/get-started/accessibility/github-command-palette), [Linear search](https://linear.app/docs/search) and [Notion shortcuts](https://www.notion.com/help/keyboard-shortcuts). Keep commands discoverable by pointer too.
- Use consistent density, contextual actions and brief motion as illustrated in [Vercel's design system](https://vercel.com/design), [Stripe's app guidance](https://docs.stripe.com/stripe-apps/design) and [Apple's motion guidance](https://developer.apple.com/design/human-interface-guidelines/motion). Check [focus visibility](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) with panels open.
- [Mapbox controls](https://docs.mapbox.com/mapbox-gl-js/api/markers/), [ArcGIS Map Viewer](https://doc.arcgis.com/en/arcgis-online/get-started/get-started-with-mv.htm), [Earth imagery](https://support.google.com/earth/answer/148094) and [Maps search](https://support.google.com/maps/answer/3092445) informed stable control positions, reversible view changes and disclosure of layer metadata. [Workshop](https://www.palantir.com/docs/foundry/workshop/overview/) informed the connection between selection, inspection and action.

## Feature inventory and review

| Surface | Problem and implementation | Verification and boundary |
| --- | --- | --- |
| Home, Work, Platform | Project-first browsing made tasks hard to locate. Search titles and aliases, explore a zoomable inventory plate with scale, and open tools directly. Avoid background route prefetch for the index. | Keyboard, no matches, reopen, zoom, reduced motion, project links and theme persistence. The preview is a reference graphic. Use Explore for live queries. |
| Approach, Capabilities, audiences for development, government and mapping | Long sections lacked shortcuts. Tightened reading hierarchy and navigation into the platform. | Desktop render, links and layout. |
| Case studies for Ann Arbor footprints, satellite, NDC, thermal and traffic | Evidence was separated from actions. Section links and workspace handoffs connect methods, sources and limitations to tools. | Desktop route captures. Tool services have their own availability constraints. |
| Sign-in, signup, account outage | Added password visibility, typing and matching feedback while retaining server checks, gate and return path. | Configured and unconfigured account tests. No production credentials used. |
| Settings, developer and user guides | Added section filtering and keyboard-accessible in-page navigation. Preserved preferences and existing document sources. | Search, anchor navigation, account rendering and phone layout. |
| Privacy, terms, accessibility and missing route | Shared type, navigation and footer make recovery and policy links consistent. | Render checks including intentional HTTP 404. No legal content revision. |
| Explore | Deferred city metadata until disclosure, added layer filter, reset, saved camera and search-result navigation. Retry preserves local layer choices. | Simulated initial 503, save, retry, WebGL recovery and credit positioning. |
| Footprint review inside the map | Added progress and next-pending navigation to reduce rescanning the queue. | Review and export tests. Human decisions remain explicit. |
| World Simulation | Restored travel controls, connected Explore, canceled obsolete searches and suspended hidden rendering. | Headless scene and camera checks, timed rendering, pane switching. |
| Driving Simulation | Made route status, movement and playback visible in the HUD. Portrait layout keeps the chase view clear. Includes junction coordination from 7b747af for route and ambient traffic. | Lane, right of way, pedestrian, stopped bus, obstruction, crossing, restriction, mobile and playback checks. Simulation behavior is a model. |
| Real Estate | Filter disclosure, reset and indexed parcel lookup reduce repeated work. Initial queries use the camera extent. Fall back to default bounds on map creation failure. | Filter focus, one initial bounds query, 3D, saved items, comparisons, history and test enquiries. Live listing availability is separate. |
| GeoData Engine | Input, Processing and Results have stage-specific overlays. Original input remains available for comparison, validation and processed GeoJSON export. | Local service ingest, rejected input, keyboard review, phone layout and published overlay. Service failure offers retry. |
| MapDiff AI | Before and after modes, classification filters, selected subset export and review actions connect geometry to decisions. | Local checkpoint workflow, publication and provenance checks. Export scope is the filtered page. |
| CV Building Footprints | Alternate narrow docks, condense connection errors and filter pending items without losing original indices. | Browser flow and companion suite. Live review backend excluded. |
| CV Scan Satellite and Venues | Adjust dated layer opacity and filter visible detections by score. Load Venues on demand. Cancel superseded transit requests and index station counts. | Opacity, upload entrance, city switching, empty search and clear. Live inference excluded. |
| ThermalPredict and data view | Separate secondary pages, inspect relative peak intensity, switch predictions and download PNGs. | Input gating and output tests. Intensity is not a temperature measurement. |
| Traffic GeoAI | Show modeled provenance, search and fit roads, synchronize city and coordinate previews, and ignore superseded response state. | Browser preset change exposed stale NYC view for Chicago. Fixed and retested. Live predictions excluded. |
| Geocoded Database / Contacts | Delay maps until authorization. Index search text, show counts and improve sign-in feedback. | Required fields and autocomplete. Authenticated records excluded. |
| NDC and 3D emissions | Filter available tools, combine sector highlighting and visibility, show counts and reset, reuse sorted coordinates and defer district lookup. | Local suite and tool interactions. Retains source-specific limitations. |
| Autonomy Roadmate | Compare candidates directly, keep shortcuts out of fields and dialogs, defer charts and trials. | Local assessment and interaction tests. Sample scoring remains identified. |

## Reproduction and scope

Use the root build with a local test account and the mapping services appropriate to the test. Start the production web app on loopback. Commands below require a fresh output directory each time. Keep images private when local data is present.

```sh
npm run build
npm run start --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3281
# In another shell
export PLATFORM_PROBE_ORIGIN=http://127.0.0.1:3281
node --env-file=apps/web/.env.local scripts/benchmark-interface.mjs /tmp/sherp-desktop desktop
node --env-file=apps/web/.env.local scripts/benchmark-interface.mjs /tmp/sherp-mobile mobile / /map /maps/real-estate /maps/realworld-simulation
DRIVE_SECONDS=22 node --env-file=apps/web/.env.local scripts/benchmark-driving.mjs /tmp/sherp-motion offline-route world
```

Compare the same route and viewport with the same service configuration. A fresh browser context per route isolates client storage. The shell sweep includes the unconfigured-service path. Separate direct companion previews and disposable local mapping services exercise actual workspaces. The earlier shell baseline is 7b747af, which includes junction changes so traffic behavior stays fixed. No new runtime packages or paid dependencies.

## Local measurements

Apple M5 Pro, Chromium headless, Metal, production Next build, loopback. A single sweep at 1440 × 900 covers 34 paths including service fallbacks and the intentional 404. A separate 390 × 844 sweep covers 13 paths in dark mode with reduced motion. Values are medians across routes. These are lab samples with varying background load. LCP is the last observed candidate, shift sums layout changes without recent input over the sample, and the load event can precede map readiness.

| Metric | Desktop before → final | Phone before → final |
| --- | --- | --- |
| TTFB, ms | 5 → 4 | 3 → 3 |
| Load event, ms | 37 → 38.5 | 37 → 41 |
| LCP candidate, ms | 24 → 32 | 28 → 32 |
| Median shift / highest shift | 0 / .063 → 0 / .063 | 0 / .117 → 0 / .098 |
| Encoded JS resources, KiB | 143 → 143 | 145 → 145 |
| Resource entries | 16 → 14.5 | 21 → 17 |
| JS heap, MiB | 4 → 4 | 4 → 4 |
| Long tasks | 0 → 0 | 0 → 0 |

The largest desktop JS heap sample increased from 396 to 429 MiB. There is no field INP, Lighthouse or production speed claim. Six rounds of switching Explore → World → Real Estate → Explore retained two top-level canvases. Post-GC main-target heap measured 34–35 MiB before and 33–35 MiB after. Median warm click through visible pane and two animation frames was about 80 ms in both runs, including driver overhead. This excludes iframe completion and GPU allocations.

### Loading strategy

Decoded bytes observed 1.3 seconds into the route probe. Counts include the shared shell and currently requested chunks. Different lazy chunks can shift cost to first use.

| Route | CSS before → final | JS before → final | Resource entries before → final |
| --- | --- | --- | --- |
| Home | 21,385 → 26,578 | 484,507 → 489,942 | 16 → 12 |
| Work | 21,385 → 26,578 | 484,507 → 484,925 | 27 → 11 |
| Explore | 137,353 → 115,658 | 1,650,950 → 1,657,346 | 22 → 22 |
| Driving | 137,353 → 55,504 | 1,548,366 → 1,554,962 | 47 → 47 |
| World | 137,353 → 31,296 | 483,751 → 487,987 | 15 → 14 |
| Real Estate | 150,231 → 117,397 | 1,615,957 → 1,621,856 | 24 → 24 |
| GeoData | 150,326 → 130,368 | 1,602,433 → 1,608,086 | 27 → 24 |
| Traffic shell | 137,353 → 31,296 | 483,751 → 487,987 | 16 → 15 |

Workspace styles follow the actual lazy panes. Attaching them only to page wrappers broke direct shell rendering during development. Moving imports to the loaded components fixed both Explore and Driving. Reduced prefetch removes 16 speculative Work requests. Search and preview controls cost extra studio bytes. Standalone companion probes at 1.35 s saw initial decoded JS reductions of 47.45% for Contacts login, 29.92% for Roadmate, 7.34% for Thermal and 3.40% for Satellite. Venues grew 0.61% and the other measured entries grew 0.02–0.09%.

Real Estate builds a property and unambiguous parcel index once per record set. For n records and h hit tests, repeated scanning took O(nh) time with constant auxiliary storage. Indexing takes expected O(n+h) total time and O(n) space. For 500 synthetic rows and 1,000 lookups over 21 alternating trials, median time including construction went from 3.093 to 0.041 ms. Exact IDs win and ambiguous parcels are rejected. The final view issues one initial bounds request instead of replacing an arbitrary first set.

### Rendering

One matched short run per version, offline Ann Arbor route for 22 seconds and World for six seconds. Canvas sizes were 1011 × 678 and 1280 × 678 respectively. Readiness includes startup and setup. These samples do not establish a general speedup.

| Metric | Driving before → final | World before → final |
| --- | --- | --- |
| Ready, ms | 6840 → 7334 | 6835 → 8073 |
| FPS / 1% low | 60.05 / 52.75 → 60.05 / 52.91 | 60.02 / 52.77 → 60.01 / 52.42 |
| Mean / p95 frame, ms | 16.65 / 17.9 → 16.65 / 18.1 | 16.66 / 18.1 → 16.66 / 18.2 |
| Render p95, ms | 3.9 → 4.1 | 2.5 → 2.7 |
| GPU p95, ms | 4.66 → 6.04 | 7.30 → 7.00 |
| Draw calls | 739 → 738 | 798 → 798 |
| Triangles | 642,664 → 642,141 | 1,851,457 → 1,856,689 |
| JS heap, MiB | 429 → 449 | 482 → 375 |

On the first integrated candidate a six-minute concurrent browser run completed two offline routes and continued into a third, 21,628 frames, 60.02 FPS, 53.62 FPS 1% low, 17.6 ms p95, 54 vehicles and 48 pedestrians. The automated traffic suite also simulates an hour of movement. Longer wall-clock usage and independent cold-start repetitions remain useful. Investigate startup and texture residency before increasing scene budgets.

## Checks and limits

- First full desktop suite after integration passed 247 of 256 Chromium tests. Nine conditional tests skipped. Seven mapping cases ran separately against local services and a disposable store, including the checkpoint. A combined burst hit the rate limit, then the groups passed in isolation. Two CV scenarios require the local companion gateway.
- A second layout pass reserved service action space, anchored portrait instruments and removed the initial property reordering. Worst measured phone shift fell from .164 in the first candidate to .098. All 18 focused tests passed, including the single-request assertion.
- All 34 desktop and 13 phone paths completed with zero uncaught page exceptions or horizontal document overflow. Additional checks included 13 tablet captures, ten WebKit route smokes, scoped axe checks for mapping in light and dark themes and keyboard navigation. These are sampled checks, not WCAG certification.
- The seven companion production builds passed, with six TypeScript checks, five scoped lint suites, 449 tests passed, one skipped and nine interactive scenarios. Root checks covered 20 Node tests, the standalone account outage test, 2,075 archived crossing controls, lint, types and the production build.
- No production data, model changes or database migrations were required. Live inference, all authenticated companion services, field telemetry, real mobile hardware and full assistive technology review remain outside these results. Keep credentials, screenshots and raw traces out of source control.

### Final compatibility pass

A wider sweep caught three issues after the initial measurements. The light policy-sheet label inherited dark text on a dark background, two guide samples needed keyboard focus for horizontal scrolling, and WebKit could not stream a large multipart Blob when rebuilding a missing offline scene. The label now follows its surface, guide code blocks accept focus and scene compression feeds gzip in 256 KiB chunks with cancellation. The binary layout and revision remain compatible with existing 2 km downloads. This bounds the input staging chunk, not the memory needed to hold the scene.

The repeat axe sweep across 18 paths in desktop light and phone dark returned no violations under the selected WCAG A/AA tags. The 26 focused Chromium checks passed. Both conditional satellite tests also passed through a local same-origin mount of the built frontend using test imagery and inference responses. In a separate persistent WebKit profile the first preparation and display took 10.15 s including 2.2 s of observation. A reload reached readiness in 3.15 s without requesting streets or scene data again. An ephemeral WebKit context did request them again. Chromium reloaded in 2.58 s. Both still request the local street manifest. These one-off diagnostics use the local 2 km source without a prebuilt scene file.
