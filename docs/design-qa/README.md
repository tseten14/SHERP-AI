# Survey Atlas browser verification

The baseline is a copy of the local checkout taken before the redesign, including its uncommitted engineering changes. Playwright opened the baseline and revised applications in headless browsers on the same Mac. Both used local app data and services. The baseline served frozen frontend source and forwarded companion API reads to the same development services. Reduced motion was enabled for the visual comparisons.

## Visual comparisons

Each image is a captured application viewport. Desktop captures are 1440 × 900. Phone captures are 390 × 844.

| Surface | Desktop | Phone |
| --- | --- | --- |
| Studio home | [Before](before/home-1440.jpg) · [After](after/home-1440.jpg) | [Before](before/home-390.jpg) · [After](after/home-390.jpg) |
| Work register | [Before](before/work-1440.jpg) · [After](after/work-1440.jpg) | [Before](before/work-390.jpg) · [After](after/work-390.jpg) |
| Footprint review preview | [Before](before/platform-1440.jpg) · [After](after/platform-1440.jpg) | [Before](before/platform-390.jpg) · [After](after/platform-390.jpg) |
| Explore Map | [Before](before/map-1440.jpg) · [After](after/map-1440.jpg) | [Before](before/map-390.jpg) · [After](after/map-390.jpg) |
| Navigate route planner | [Before](before/navigate-1440.jpg) · [After](after/navigate-1440.jpg) | Shares Explore Map's responsive viewport |
| RealWorld Simulation | [Before](before/maps-realworld-simulation-1440.jpg) · [After](after/maps-realworld-simulation-1440.jpg) | [Before](before/maps-realworld-simulation-390.jpg) · [After](after/maps-realworld-simulation-390.jpg) |
| A2 Building Footprints | [Before](before/tools-a2-footprints-1440.jpg) · [After](after/tools-a2-footprints-1440.jpg) | [Before](before/tools-a2-footprints-390.jpg) · [After](after/tools-a2-footprints-390.jpg) |
| CV Scan Satellite | [Before](before/tools-cv-scan-satellite-1440.jpg) · [After](after/tools-cv-scan-satellite-1440.jpg) | [Before](before/tools-cv-scan-satellite-390.jpg) · [After](after/tools-cv-scan-satellite-390.jpg) |
| ThermalPredict AI | [Before](before/tools-thermalpredict-ai-1440.jpg) · [After](after/tools-thermalpredict-ai-1440.jpg) | [Before](before/tools-thermalpredict-ai-390.jpg) · [After](after/tools-thermalpredict-ai-390.jpg) |
| Traffic GeoAI | [Before](before/tools-traffic-geoai-1440.jpg) · [After](after/tools-traffic-geoai-1440.jpg) | [Before](before/tools-traffic-geoai-390.jpg) · [After](after/tools-traffic-geoai-390.jpg) |
| NDC emissions map | [Before](before/tools-ndc-data-explorer-1440.jpg) · [After](after/tools-ndc-data-explorer-1440.jpg) | [Before](before/tools-ndc-data-explorer-390.jpg) · [After](after/tools-ndc-data-explorer-390.jpg) |

## Browser and responsive coverage

Chromium and WebKit each visited 29 top-level addresses at desktop and phone widths. Of those, 28 displayed published pages or workspaces with HTTP 200, and the unpublished Molokaʻi project returned its expected 404. Each engine completed 58 visits with zero uncaught page exceptions and zero horizontal document overflow in the measured pages and their same-origin frames. [Chromium](after/core.json) · [WebKit](after/webkit.json)

Chromium checked ten priority surfaces at 320, 768, 1280 and 2560 CSS pixels. The first 320px run found a 3px overflow in the map toolbar. All 40 final checks fit. On phones the map controls move into a bottom panel, and the imagery analysis workspace stacks its map and inspection controls. [Viewport results](after/display.json)

The direct-route inventory covers 59 companion addresses, including the Uganda country workspace, role-gated pages, climate dashboards, thermal documentation, venue search and traffic login. The checks record the observed route, visible content, response, page exceptions and page width. A page can return its login or authorization gate. Record-specific editing, credentialed administration and writes to persistent data are outside the exercised workflows. [Baseline inventory](before/internal.json) · [Revised inventory](after/internal.json)

## Accessibility and functional checks

Axe-core 4.14.1 checked WCAG A and AA rules through 2.2 on the default desktop state of all 29 top-level routes and their five mounted frames. Among the ten baseline priority pages, axe identified seven affected elements across the RealWorld compass, A2 controls and Traffic map. A first redesign pass also found a homepage CTA whose accessible name omitted its visible wording. There were zero reported violations in the 34 final document scans. Manual keyboard checks covered opening the switcher with Enter, tabbing through it, closing it with Escape, restoring focus and toggling the map inspector. Screen-reader sessions, touch hardware and all open-dialog states remain unverified. [Priority scans](after/core.json) · [Additional route scans](after/accessibility.json) · [Keyboard checks](navigation.json)

| Workspace | Interaction exercised |
| --- | --- |
| A2 | Switched between Review, Layers and Scan on the loaded Ann Arbor map. |
| CV Scan Satellite | Uploaded the repository's test image to local SAM 3, received an HTTP 200 detection response, and switched the detection overlay off and on. |
| ThermalPredict AI | Uploaded the RGB test image, submitted it to the prediction service and displayed the returned thermal image. |
| Traffic GeoAI | Switched between driving-route and radius controls, selected Tokyo and checked that the latitude updated. |
| NDC | Loaded Uganda emissions, changed to 2022, selected Buildings and zoomed the map. |

The initial bulk traversal reached the local NDC service's read-rate limit. The final visual captures verified the data-loaded state after restarting the local QA service. A subsequent test missed the Buildings control because its 2022 accessible name includes a percentage. Matching the sector name and its value exercised the control successfully. One repeated SAM 3 request also timed out in the browser during concurrent development activity. A fresh upload passed with a real response and visible overlay. [Final interaction records](workflows.json)

## Performance

Five interleaved measurements per version and route followed an excluded warm-up visit. Each used a fresh headless Chromium page and the same desktop viewport. Figures are median local development measurements. CSS totals reflect decoded stylesheets for the top-level document, excluding iframe styles and runtime-injected styles.

| Route | DOM ready, before → after | First contentful paint, before → after | CSS KiB, before → after |
| --- | ---: | ---: | ---: |
| Home | 55 → 75 ms | 68 → 80 ms | 25 → 31 |
| Work | 44 → 58 ms | 48 → 64 ms | 25 → 31 |
| Footprint preview | 37 → 53 ms | 44 → 60 ms | 25 → 31 |
| Explore Map | 31 → 31 ms | 36 → 36 ms | 110 → 115 |
| RealWorld Simulation | 32 → 34 ms | 36 → 36 ms | 37 → 45 |
| Thermal workspace shell | 43 → 42 ms | 44 → 44 ms | 26 → 32 |

The reading pages loaded more CSS and painted later in this sample. Map and simulation first paint held steady. Tile readiness, model runtime, route planning and sustained driving frame rate require separate measurements. Localhost latency, active development tooling and software-rendered graphics limit conclusions about end-user hardware and networks. [Raw timing runs](performance.json) · [Production-build timing runs](production-timings.json)
