# SherpAI · Survey Atlas

The subsequent platform upgrade retains the workspace across module switches. Its release report covers the current shell, simulation and scientific tools. [Platform upgrade](../../platform-upgrade/README.md)

## Design decision

SherpAI serves two distinct visits. A practitioner opens an instrument to inspect a place or run a model. A reader visits a project record to find its method, sources and limits. The homepage now gives both a direct entry. A map drawn from the packaged Ann Arbor inventory establishes what the product works with before the visitor opens WebGL.

| Direction evaluated | Visual and interaction model | Assessment |
| --- | --- | --- |
| Survey Atlas · selected | Paper reading surfaces, dark geographic canvas, ruled registers, a compact instrument header, teal actions and ochre highlights | Accommodates imagery, field inventories, dense model controls and long source records. Existing CSS variables reach both the Next.js shell and the embedded tools. |
| Control room | Dark surfaces throughout, persistent telemetry columns and an always-visible command rail | Suits driving and imagery inspection. Permanent side rails take too much space on a phone and dark prose panels make long project records harder to scan. |
| Studio portfolio | Large project imagery, generous type, studio navigation and sequential case studies | Strong for describing the work. Repeated portfolio framing delays returning operators and pushes map controls away from their working context. |

## Initial redesign audit and changes

| Surface | Baseline observation | Implemented response |
| --- | --- | --- |
| Homepage | A fictional relief illustration led the page. A large MAP button was the only direct workspace entry. | Street geometry and surveyed tree points from the packaged archive lead the page, with scale and attribution. The workspace directory exposes the analysis tools. The original interactive demonstration remains available and labeled. |
| Work, case studies, insights, audience, studio and legal routes | The header disappeared on interior pages. Headings and card imagery took precedence over the text and sources. | Shared studio navigation, route-aware active states, restrained headings, ruled records and aligned source panels. The A2 case study links to the workspace containing its documentation. |
| Shared navigation | Each tool repeated a long row of destinations. Smaller displays required scrolling or wrapping before the map controls. | One grouped workspace switcher on the map, simulation and all five companion wrappers. Native disclosure, keyboard navigation, Escape, focus return and outside dismissal. Tool switching keeps the same browser tab and uses each document's own content security policy. |
| Explore and Navigate | Global links competed with local modes and the place search floated apart from the inspector. | Keep Explore and Navigate beside the switcher. Group search with the inspector, use compact basemap controls and distinguish road classes by zoom. The viewport remains available when the inspector collapses. |
| RealWorld Simulation | Playback progress was read-only. Search, controls, credits and scene information competed for space on small screens. | A keyboard-operable timeline shows elapsed and total route time, seeks the simulation, and updates the vehicle and camera. Source credits and settings occupy compact disclosures. Drive and Walk retain their respective camera and movement controls. |
| A2 | The map, review sidebar, database and documentation had differing panel and control treatments. | Shared shell colors, review/layer/scan mode states, aligned documentation and database controls, and a narrower treatment on phones. |
| CV Scan Satellite | A countdown implied a known inference duration. The output needed a direct comparison with the submitted image. | Processing feedback follows the job. Operators can inspect the original and toggle the detection overlay after inference. |
| ThermalPredict AI | Decorative heat imagery implied measured data. Pipeline diagrams and output panels obscured the model's evidence boundary. | Clear RGB input and prediction views, compact architecture and dataset documentation, and explicit relative-intensity labeling alongside the prediction. |
| Traffic GeoAI | Map controls, coverage analysis and road-class charts used competing card treatments. The contact database used a different visual system. | Shared form and slider states, map controls and register-style analytical surfaces. The separate contact sign-in shares the visual foundation. |
| NDC Data Explorer | Map, country selection and dashboard cards used a different palette and hierarchy from the host workspace. | Shared card, table, badge, sidebar and heading styles, plus changes to country selection, map and home views. Existing route guards continue to control protected views. |
| Fallbacks | Missing pages dropped into the framework UI. Unavailable companions need to retain a path out. | Studio recovery for missing pages and render errors, plus a workspace switcher above service recovery and retry. |

## Applying the system

- **Surfaces.** Paper is the reading surface, raised ivory supports inputs and panels, and deep teal frames maps. Use one-pixel separators between adjacent records. Use a shallow shadow on temporary overlays where their stacking order matters.
- **Color.** Ink and muted ink carry text. Teal identifies actions and selections on light backgrounds. Light ochre highlights a selection on dark chrome. The theme also defines water, vegetation, warning and danger. Scientific legends belong to the model or data layer.
- **Type.** Use the existing local Avenir Next and Segoe UI stack for prose and controls. Use the data face for coordinates, short labels, scale, units and timings. Values that change during observation use tabular numerals. An instrument title should fit beside its controls.
- **Geometry.** The spacing scale runs through 4, 8, 12, 16, 24, 32, 48 and 64 px. Controls use a 4 px radius. Two columns support study and source comparisons, then stack at smaller widths. Map and simulation styles have dedicated small-screen layouts.
- **Interaction.** Visible labels carry the action. An arrow marks entry into a workspace. Prefer native buttons, ranges, summaries and links. Distinguish hover, focus, active and disabled states. The base styles honor reduced motion.
- **Implementation.** The shared source files are [token values](../../../packages/tokens/src/tokens.json), [CSS variables](../../../packages/tokens/src/styles.css), [shared chrome](../../../packages/tokens/src/chrome.css) and [companion bindings](../../../packages/tokens/src/companion.css). The web components include [workspace switching](../../../apps/web/src/components/workspace/workspace-switcher.tsx), [studio navigation](../../../apps/web/src/components/site/site-header.tsx) and the [project register](../../../apps/web/src/components/site/project-plates.tsx).
- **Map provenance.** The [plate renderer](../../../apps/web/scripts/render-atlas.py) runs offline against the packaged snapshot and writes a small WebP. Its local projection uses longitude scaled by the cosine of the center latitude. The 500 m bar spans 500/3800 of the plate width. Tree points are read directly from inventory geometry. The interactive map retains its original geospatial sources and visualizations.

## Product references

The following decisions are SherpAI design judgments informed by the referenced interfaces.

- Keep the viewport available as controls change, and let operators choose a basemap independently of layers. [ArcGIS Map Viewer](https://doc.esri.com/en/arcgis-online/latest/get-started/get-started-with-mv.html) · [Mapbox styles](https://docs.mapbox.com/mapbox-gl-js/guides/styles/) · [Google Maps layers](https://support.google.com/maps/answer/3092439) · [Google Earth measurement](https://support.google.com/earth/answer/148134)
- Put inspection controls near the selected object, group related destinations, and keep the same actions reachable by keyboard. [Figma properties panel](https://help.figma.com/hc/en-us/articles/360039832014-Design-prototype-and-explore-layer-properties-in-the-right-sidebar) · [Linear contextual menus](https://linear.app/now/invisible-details) · [Palantir Workshop](https://www.palantir.com/docs/foundry/workshop/overview/)
- Keep driving telemetry stable while the world moves. Reserve dense analytical layouts for values that an operator can use. [Tesla touchscreen and car status](https://www.tesla.com/ownersmanual/model3/en_us/) · [Bloomberg terminal monitor example](https://lei.bloomberg.com/assets/resources/Bloomberg_LEI_Webportal_UserGuide.pdf)
- Use shared type, color and layout rules so that reading pages and instruments can differ in density while retaining the same hierarchy. [Apple layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout) · [Vercel Geist](https://vercel.com/geist/introduction)

## Verification artifacts

The QA folder contains paired [baseline captures](../../design-qa/before), [redesigned captures](../../design-qa/after), [workflow checks](../../design-qa/workflows.json) and [performance observations](../../design-qa/performance.json). The test matrix distinguishes opening a route from exercising a workflow, and local development timings from production performance.

### Local production build comparison

Five fresh Chromium contexts per page and version, alternating baseline and redesigned localhost servers after one warmup pair. The viewport was 1440 × 900 with reduced motion. Median first contentful paint increased by 8–12 ms on the three reading pages. These short loopback measurements describe this machine and this build. The separate development runs cover map and simulation startup. [Production measurements](../../design-qa/production-timings.json)

| Route | First contentful paint before → after | DOM ready before → after |
| --- | --- | --- |
| Home | 32 → 44 ms | 23 → 39 ms |
| Work | 28 → 36 ms | 20 → 31 ms |
| Footprint review exercise | 28 → 40 ms | 21 → 33 ms |

### Initial redesign verification

The integrated working checkout passed the Next.js production build, ESLint, TypeScript and all 37 Playwright regressions. These cover map context recovery, same-tab workspace switching, vehicle handoff, camera modes, seeking and streamed routes, as well as the keyboard-operated footprint review and CSV export. The six companion frontend builds passed. Companion suites reported 567 passes and one skip across A2, CV, Thermal, Traffic and NDC.

The redesign is committed locally. Verification included the existing uncommitted engineering changes in the working checkout. Opening a different mapping document keeps the user in the SherpAI workspace and can reinitialize module-local state. Temporal thermal comparisons and calibrated temperature uncertainty require data the current prediction service does not supply. Traffic estimates and simulated motion retain their source limitations. The [verification report](../../design-qa/README.md) records device, accessibility and credentialed-workflow coverage.
