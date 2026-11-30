# SherpAI platform verification

Headless local verification on November 29, 2026 covered the public studio, the native maps, the five embedded applications and their shared shell. The former workspace came from commit `b046288` with the checkout’s existing local edits preserved. All service requests used local development or loopback production servers. No production records were written.

## Browser and responsive results

| Exercise | Result |
| --- | --- |
| Cross-module session | All 17 checks passed in desktop Chromium at 1440 × 900, phone-sized Chromium at 390 × 844 and phone-sized WebKit at 390 × 844. No uncaught page errors or error-level console messages occurred in those sessions. |
| Routing and state | Navigate opened the planner on the retained Explore canvas. The shell survived back and forward. Reloading Navigate and Traffic opened the requested module. Active location (42.279°, −83.741°), zoom 16.25, bearing 37°, pitch 30°, Dark basemap, header and canvas were restored after visiting every companion and the simulator. |
| Embedded applications | A2 switched review tabs. CV opened the SAM image workflow. Thermal retained its unsent RGB image preview. Traffic placed a preset at Tokyo. NDC switched mapped emissions to 2022. Each tool returned to the same iframe window after the other four had opened. The simulator returned to the same rendered canvas. |
| Direct entries | 29 routes at both 1440 and 390 px returned 56 HTTP 200 responses and two expected HTTP 404 responses for the unpublished Molokaʻi project. No uncaught page errors or document overflows were recorded in the host or measured frames. |
| Accessibility | Settled desktop screens across the same 29 routes had zero automated axe-core WCAG A/AA findings, including inner companion documents. Visible controls were loaded and fonts settled before each frame scan. Keyboard, focus and pointer flows are covered by the browser regression suite. Screen-reader use and full WCAG conformance require separate human evaluation. |
| Additional displays | All eight workspace destinations retained usable shell bounds at 320, 768, 1024, 1512, 2560 and 3440 px. No horizontal document overflow occurred in these 48 checks. The viewport height equaled header plus active pane height in every case. |
| Production | [The final serial production run](production-tests.json) passed all 47 tests in 2.3m. The Next.js build completed, typechecked and generated 35 static entries. The automated suite covers measured geometry, simulated trajectory, vehicle motion and route handoff, context recovery, camera controls, public content, API validation and shell navigation. |

The integrated development service was restarted after companion dependency and backend changes. All five local frame URLs returned HTTP 200 and their readiness endpoints reported a mounted service. [Service results](services.json).

An earlier two-worker production run passed 45 of 46 tests. The extended simulator test reached its 80-second deadline on an enabled Pause control. The serial rerun passed that complete case in 51.4 seconds and included the subsequent additional regression.

The 51 cross-module checks are three executions of the same 17 scenarios. Viewports were emulated on this Mac. WebKit was the Playwright engine. Smaller-screen tests exercised browser behavior and layout rather than a physical touch device.

Cross-module records are available for [desktop Chromium](chromium-1440.json), [mobile Chromium](chromium-390.json) and [mobile WebKit](webkit-390.json). The [route audit](pages.json) includes per-frame results and accessibility findings. The [display audit](displays.json) records geometry at every tested width.

## Before and after

| Metric | Before | After |
| --- | ---: | ---: |
| Explore → first Thermal frame visible, integrated development server | 1,186 ms | 512 ms |
| Thermal → Explore canvas visible, integrated development server | 474 ms | 317 ms |
| Top-level requests across one round trip | 2 in every run | 0 in every run |
| Original map canvas, document and selected Dark style restored | 0 of 5 | 5 of 5 |
| Direct Explore DOM ready, local production | 16 ms | 19 ms |
| Direct Explore first contentful paint, local production | 20 ms | 24 ms |
| Direct Explore canvas element inserted, local production | 314 ms | 358 ms |
| Local PostGIS name search, 30 features | 26.72 ms | 26.88 ms |
| Local PostGIS bounding box, 654 features | 5.48 ms | 5.29 ms |
| Local PostGIS 500 m scene, 6,527 features | 69.35 ms | 73.00 ms |

Values are medians of five observations. Both switch medians fell in the final development run and map identity stayed intact. The [intermediate Turbopack run](after-switch-turbopack.json) measured 1,530 ms outward and 114 ms returning. The final integrated launcher uses Webpack in development, so these observations include a compiler change. Production first paint and canvas insertion were slower in the matched-build sample.

Switch measurements cover opening the workspace menu, selecting a link and waiting for the frame or canvas element. A visible iframe can precede its imagery, model or data. Every round used a fresh browser context at 1440 × 900 with reduced motion. The browser ran with software WebGL. Development service initialization and concurrent local work can affect those timings. The production paint comparison alternated the two loopback builds, used five fresh browser contexts per build, and excluded a warm-up load per build. Initial paint can precede the first map tiles. These checks do not estimate end-user network speed or GPU frame rate.

[Switch measurements before](before-switch.json) and [after](after-switch.json) include every trial. The [production paint measurements](initial-paint.json) distinguish DOM and paint events from canvas insertion. Run `node docs/platform-upgrade/measure-workspace.mjs http://127.0.0.1:3000` with the integrated development service available to repeat the switch exercise.

### API and data integrity

The matched before/after production comparison alternated two localhost servers backed by the same local PostGIS dataset. Eight read-only requests each ran once to warm caches, then five times per server. Each build returned all expected response codes. The search, bounds and scene responses contained zero missing identities, duplicate identities or invalid longitude/latitude positions. Oversized scene radius, short text and degenerate bounds returned 400. An out-of-coverage scene returned 404. The local development inventory reported 214,514 records. These are sample integrity checks. They do not establish building survey accuracy, completeness of lane data or thermal model calibration.

[Production API measurements](production-api.json) include individual timings and integrity counts. Earlier [development baseline](before-api.json) and [development comparison](after-api.json) include local application overhead. Repeat with `python3 docs/platform-upgrade/measure-api.py BEFORE_ORIGIN AFTER_ORIGIN`.

### Visual records

| Workspace | Desktop | Phone |
| --- | --- | --- |
| Explore | [Before](before-explore.jpg) · [After](after-explore.jpg) | [Phone](explore-390.jpg) |
| Navigate | [Desktop](navigate-1440.jpg) | [Phone](navigate-390.jpg) |
| RealWorld Simulation | [Desktop](realworld-1440.jpg) | [Phone](realworld-390.jpg) |
| A2 Building Footprints | [Desktop](a2-footprints-1440.jpg) | [Phone](a2-footprints-390.jpg) |
| CV Scan Satellite | [Desktop](cv-scan-satellite-1440.jpg) | [Phone](cv-scan-satellite-390.jpg) |
| ThermalPredict AI | [Desktop](thermalpredict-ai-1440.jpg) | [Phone](thermalpredict-ai-390.jpg) |
| Traffic GeoAI | [Desktop](traffic-geoai-1440.jpg) | [Phone](traffic-geoai-390.jpg) |
| NDC | [Desktop](ndc-data-explorer-1440.jpg) | [Phone](ndc-data-explorer-390.jpg) |

The [original design audit](../design-qa/README.md) contains the prior release’s studio and companion screenshots. The captures above show real local workflows during the integration pass. Rendering and UI changes made after a capture are documented by the subsequent production and feature tests.

## Development hot reload

Two 11-second browser samples on the original failing integrated development process recorded 250 and 262 top-level requests. The Next HMR socket repeatedly requested a document reload for a hash mismatch, and neither sample reached a map canvas. A fresh process could stay healthy even with the same saved build artifacts. Reusing those files alone did not reproduce the failure. The exact trigger for the initial Turbopack version divergence remains unidentified.

The custom development launcher now selects Webpack Fast Refresh for the Next shell. Companion Vite servers retain hot reload, and the production build continues to use Turbopack. On a fresh process with an empty generated development directory, the first browser session visited every module. The map and Thermal each remained idle for 11 seconds. The session made one document request, retained the same canvas and header on return and received zero forced reloads. A second, warm run passed the same checks. Editing and reverting workspace CSS and switcher component text updated the screen without navigation and preserved the map. Editing the map shell itself refreshed its child canvas while preserving the current document.

Run `node docs/platform-upgrade/check-dev-session.mjs` against the integrated local server to exercise the development regression. [Cold and warm development evidence](dev-reload.json).

## Issues confirmed in this pass

| Severity | Observed cause and effect | Resolution and verification |
| --- | --- | --- |
| High | A module change requested a new document and discarded the selected Explore style and canvas. | The persistent shell retained both through five of five benchmark rounds and across all eight module destinations. |
| High | WebKit blurred the menu’s summary after pointerdown on a link. The menu closed before pointerup, which landed on the underlying map and canceled navigation. | Removing blur-based dismissal restored WebKit switching. A regression exercises focus moving outside the menu between pointerdown and pointerup. |
| High | Local development chose a new MongoDB socket when an instance already had the configured database open. | Startup now detects the active lock owner and socket. Default integrated startup connected, and Traffic opened its mounted interface. |
| Medium | Workspace brand text inherited an insufficient contrast color. | Explicit shell foreground passed the repeated axe scans. |
| Medium | The simulator’s generic landmark container carried a prohibited accessible-name attribute. | The scene and minimap landmark collections now expose a named group. Settled screen audit passed. |

The production-only npm registry audit inspected 11 lockfiles. Summing each lockfile’s counts, the baseline had 6 critical, 47 high, 18 moderate and 9 low advisories. The post-upgrade audit returned zero in all 11. A dependency can appear in multiple locks. The registry results are point-in-time package advisories and exclude development dependencies, Python packages and manual penetration testing. [Before registry audit](before-npm-audit.json) · [After registry audit](after-npm-audit.json).
