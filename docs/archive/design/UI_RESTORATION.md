# SherpAI visual restoration

## Scope and baseline

The first platform-wide presentation commit was `5f92330` on December 13, 2026 at 10:29 Eastern. Its parent `7b747af` is the last pre-redesign revision and the comparison baseline in [the original interface report](PLATFORM_REDESIGN.md). The report also mentions `ffec018`, which precedes a driving junction fix. The comparison uses the later parent. The local backup branch `backup/pre-ui-restore-c2de0f3` holds the starting implementation. Work took place on `fix/restore-original-ui-ux`.

## Inventory before editing

The audit compared 148 changed paths against the reference. A TypeScript syntax scan across 574 JSX, TSX and HTML sources recorded 2,158 potential interactive or semantic elements, including custom widgets and repeated templates. The inventory also covers 40 Next page and route sources and 153 test source files. These are source counts. A single template can generate many controls and some elements only appear with a configured service. The [feature inventory](PLATFORM_REDESIGN.md#feature-inventory-and-review) and the checks below cover the public interfaces and the later fixes.

| Area | Behaviors to preserve and check |
| --- | --- |
| Studio, header, footer and switcher | Sign out, theme persistence, settings, direct navigation, keyboard task lookup, aliases, focus return, no results, inventory zoom, pan, reset, scale and attribution |
| Work, five project pages, approach, capabilities, audiences, policies, missing page | Linked cards, project records, source and scope anchors, tool handoffs, keyboard and recovery links |
| Login, signup, settings and guides | Session checks, outages, redirects, password display and confirmation, account details, shortcuts, guide search, anchor navigation and scrollable code |
| Platform and Explore | Candidate comparison, accept/reject, progress, next pending, sample export, address search, bookmark and restore, layers, retry, routes, measurements and map recovery |
| Driving | Map loading, camera and layers, full screen, traffic and pedestrian options, vehicles, weather, graphics, saved scenes, roadworks, braking, reroutes, shared speed, signal timing, collisions, streamed handoff, terrain, paving and imagery |
| World | Globe, search, coordinates, Explore handoff, walking, travel modes, labels, graphics, time, units, weather, profile, full screen, pausing inactive views and retry |
| Property | Bounds and 3D, filters, reset, layers, history, saved properties, comparisons and test inquiries |
| GeoData and MapDiff | Ingest, validation, ETL stages, original and processed overlays, before/after, proposal filters, review, export, publication, recovery and provenance |
| Building Footprints and Satellite | Mobile docks and retry, indexed pending selection, detection confidence, dated imagery opacity, entrances, venues, station search and transit cancellation |
| Thermal, Traffic and Contacts | Upload gating, predicted views, peaks, PNGs, dataset, route/radius, coordinates, presets, stale results, search, provenance, sign-in and protected map loading |
| NDC and Roadmate | Tool search, sector visibility, highlights, counts, reset, candidate ranking, shortcuts, lab charts, scenario and plan navigation |

## What changed

The restore uses the earlier Avenir typography, 76rem content width, blue-gray and teal palette, amber map accents, original public headings, two-column landing page, Ann Arbor plate, project gallery spacing and grouped directory. It also restores the earlier card edges, spacing, labels, hover states and transitions across the property, mapping, simulation and analysis interfaces. The NDC standalone build includes the same shared tokens.

The newer primary links remain in the header. The inventory zoom controls share the plate caption with the attribution. Workspace and guide search, review progress, source links, keyboard navigation, focus styles, reduced-motion preferences and responsive controls remain available. The header wraps earlier to accommodate the extra links. Building Footprints retains the mobile panel switcher so the map stays accessible. The emissions legend retains the wider checkbox column and allows long labels to wrap clear of the percentages.

Driving uses the earlier dark instrument colors with the current route, traffic, pedestrian and display controls. World Simulation uses its original scene styles with additional space for the settings dialog, coordinates, fullscreen and Explore handoff. The changes leave the simulation clocks, models, renderers, geometry, imagery, map data, traffic decisions and collision code untouched. No backend, database, API, authentication, security policy, cache, dependency or test implementation changed.

## Checks on December 13, 2026

Validation used isolated builds of the committed versions and the selected presentation files. Local account-page work and other unrelated working files stayed outside the comparison and commit.

- Compared all 2,158 source entries by tag, label, destination and event attributes, allowing for movement between files. The multisets match. All 40 route sources and 153 test source paths match. The desktop property list showed different addresses because the restored panel width changes the visible map bounds. The control count remained the same.
- Built the Next site with and without the optional analysis tools. The static homepage and workspace security headers require the analysis flag at build time. After rebuilding with it enabled, 282 Playwright checks passed with no retries. The nine checks gated by local services passed separately. Five exercised mapping workflows, two covered GeoData and two covered Satellite capture and dated imagery. The mapping suites used separate disposable PostGIS environments after a combined run reached the ingestion rate limit. Satellite used a local gateway and test imagery.
- The shared-clock check matched vehicles, pedestrians and lights at equal simulated times from 1× through 8×. A crossing test timed out once under overlapping test runs. It passed on retry, in the full analysis-enabled suite and in three further isolated runs. World settings worked at four widths, including 320px. Coordinate selection and fullscreen entry and exit passed.
- Site lint, types and production build passed, as did 21 Node checks. The seven companion builds passed. Six typed apps passed type checking and 614 companion unit tests passed with one existing browser-only diagram test skipped. The Contacts app has no unit suite. Nine companion browser flows passed, including mobile panel switching, location input, venue filtering, upload gating, imagery controls, sector selection and route selection. Building Footprints passed four additional touch layouts. Long sector names cleared their percentages across eight widths.
- Site accessibility scans covering 22 paths in desktop light and mobile dark modes returned no violations under the selected WCAG A and AA rules. The homepage controls were checked at 13 widths from 320px to 1920px. Automated checks cannot cover every assistive technology, production data source, authenticated third-party integration or live model response.
- Satellite and NDC lint completed without errors. Thermal, Traffic and Roadmate still report 3, 4 and 23 lint errors respectively in unchanged files. Each report matched the starting revision after normalizing the temporary directory. No rules were disabled.

## Visual and performance comparison

The local gallery includes 34 site routes and ten standalone companion views at desktop and mobile sizes for all three versions. Settings values are masked. The route sweep includes the intentional missing page, unconfigured service states and companion launch screens. The companion captures show the actual apps. All 264 screenshots decoded successfully. No page-level horizontal overflow or uncaught page errors were recorded in the final sweep.

For each image, the mean absolute difference from the reference was computed across the three RGB channels. All 88 restored views were closer to the reference than the starting views in this capture. The mean difference on a 0–255 scale fell from 13.50 to 4.51 on desktop and from 24.28 to 13.10 on mobile. This measure includes map tiles, motion, added controls and dynamic content. It does not establish pixel identity.

The site sweep recorded the same aggregate rounded JavaScript transfer before and after, 6,395 KiB on desktop and 6,392 KiB on mobile. Paired GPU-enabled local homepage checks used the same preloaded image. Median largest contentful paint across seven fresh contexts was 48 ms for both desktop builds and 40 ms before versus 48 ms restored on mobile. Across eleven repeat visits, median first and largest contentful paint were 24 ms for both builds at both widths. The fresh mobile difference is under one 60 Hz frame. These loopback measurements do not predict production latency or sustained frame rates on other hardware.
