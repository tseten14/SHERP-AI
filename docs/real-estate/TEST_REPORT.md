# Ann Arbor Real Estate Explorer QA

## Functional coverage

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

The default install has no authorized market feed, transaction history, property photos, floor plans, tours or permit feed. The context panel shows mapped transit stops. Timetabled transit routing requires an authorized feed and router support. A private persistent store must be configured to accept real enquiries. Local SQLite is intended for a single writer host. The aerial image is a dated central-city crop. Review the [source and coverage register](DATA_SOURCES.md) before changing the coverage or redistribution model.
