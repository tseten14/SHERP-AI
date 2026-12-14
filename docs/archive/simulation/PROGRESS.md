# Ann Arbor simulator progress

## Stage 1 · Approved and completed on local main

Game Mode retains drive-and-collect and its exports. Explore remains the quick manual drive entry. Navigate owns the route and autopilot entry. All three will use the same simulator. See the [architecture](ARCHITECTURE.md) and [approved plan and audit](STAGE_1_PLAN.md).

| Local checkpoint | Production verification before commit |
| --- | --- |
| `3ff69e0` expanded city inventory, importers, licenses and local tiles | Build and 24 Playwright tests passed. Expanded SQLite archive passed its integrity check. |
| `616901a` Street performance | Build and 24 tests passed, including high-DPI Street entry, keyboard acceleration, HUD data and resolution restoration. |
| `a749b50` integrated four upstream navigation commits | Build and 25 tests passed. Live Hill Street benchmark and mode smoke checks passed. Lightweight restore tag `pre-upgrade` points here. |

Each checkpoint was built from an export of the staged Git index. Chrome ran against the production server and local tile archive. The generated development-route paths in `apps/web/next-env.d.ts` remain an unstaged local change. The final push is scheduled after Stage 7.

### Street and Navigate measurements

On the same Mac with Chrome 158, a 1512 × 763 viewport at 2× device scale, and 4× CPU slowdown, the Street test sampled 2.5 seconds parked and 7 seconds driving. Both captures ended on the campus service road at 24 km/h.

| Metric | Data checkpoint | Integrated restore point |
| --- | ---: | ---: |
| WebGL draw calls while parked | 114,912 | 0 |
| Animation-frame cadence while driving | 55.6 fps | 58.0 fps |
| Drive frames longer than 33.5 ms | 7 | 1 |
| Driving p95 frame interval | 16.8 ms | 16.8 ms |
| Street drawing buffer | 3024 × 1354 | 1890 × 846 |

[Street before](../../screens/stage-1-street-before.png) · [Street after](../../screens/stage-1-street-after.png). The camera pitch changes the extent in view. These are single runs of the same input sequence. They establish a local baseline for the vehicle and graphics stages. Cross-device 60 fps and input-to-pixel budgets remain to be measured.

The South Main to Hill Street drive used live Valhalla at 1×. The turn cue appeared 164 m before the turn, the car projected inside the viewport in all 1,776 samples, and the exit street was visible. The p95 frame interval was 16.8 ms, peak bearing change was 0.79°, and the benchmark recorded zero sharp building-count drops. Additional browser checks exercised Explore layer toggles, Street acceleration, 2D/3D and both Labs tabs. The suite also covered Game Mode scanner/collection state and WebGL recovery.

### Open issues and planned work

- The bundled city archive includes OSM, city trees, city parks and 552 EPA facilities. FEMA and Overture Places import paths exist but their records are absent from this release. The Overture credits URL lacks a page. Stage 2 should generate credits from the published manifest and contributor notices.
- Of 50,675 building features in the zoom-16 snapshot, 89 have explicit OSM heights, 2,907 use levels and 47,679 use area estimates. Survey-grade heights, lidar enrichment and a versioned hosted publication are pending.
- The legacy importer deletes and reloads selected source rows. Confirm the hosted Supabase project reference and audited mirror input before publication. The map-side SAM 3 mirror remains planned. A2 is the editing authority.
- The prior separate A2 baseline at `3ba3a82` had 182 passing tests and two known non-blockers. The square scan selector matched both **Scan Grid** and **Scan square**. The network failure assertion expected “Failed to fetch” after the wrapper adopted a friendlier message.
- The original GLB, fixed-timestep vehicle dynamics, default Reality style and runtime budgets remain future-stage deliverables.

**Exact next step.** On “continue,” re-read this log and prepare the Stage 2 plan for height-first ingestion, source licenses and provenance, coverage reporting, tile serving, and safe hosted publication. Present that plan for approval before implementation.

## Stage 2 · Local pipeline checkpoint verified

- Local PostGIS release `5b376d0f5ba4f8e66f38b823` stages the buffered OSM inventory and 800 new heights from downtown Washtenaw lidar. The [coverage report](../../DATA_COVERAGE.md) has city and buffer counts, attribution, known gaps and matched previews. The [pipeline guide](../../../data-pipeline/README.md) has reproduction commands.
- Martin served both the inventory and height tiles through a read-only role. Resubmission returned the same versions and counts. The app's packaged archive remains the current default.
- Explore and Map Lab list sources from the current inventory manifest. The Overture contributor credits link resolves.
- City building footprints have a downloadable height field and unspecified item license. Further licensed source imports, multi-source conflation, citywide lidar, terrain tiles and the A2 mirror are pending. The companion editor controls geometry and review.
- The connected Supabase account lists `Database-Geolocation`, but the checkout has no verified hosted target. Hosted load and application tile cutover are pending.

**Stage 2 follow-up.** Extend usable licensed sources and the verified height coverage. The later deployment decision below selects the laptop database for publication.

## Stage 3 · Car and driving controller verified

- The user advanced to the car stage while the hosted Stage 2 target remained unconfirmed. The Stage 2 local inventory and preview are available for future publication.
- The original 61 KiB GLB has paint, rolling and steering wheels, body motion, responsive brake lamps, turn indicators and a soft shadow. The fallback uses procedural geometry. Vehicle settings and paint persist in browser storage.
- Street and Game Mode share fixed 30 Hz road-guided dynamics with interpolation, speed limits, corner braking and 1×–8× controls. Navigate uses interpolated speeds, a speed readout, 8× Fast preview and nearby rejoining after manual takeover.
- Production and 31 Playwright tests passed, including 30/60/120 Hz invariance, braking and reversing, a rounded junction, manual takeover and blocked-GLB operation. The live Hill Street drive preserved the cue and car framing. On matched fresh runs the p95 frame interval was 33.4 ms before and after. [Stage 3 measurements and screenshots](../../map/vehicle-stage-three.md)
- Drive paths use road geometry and mapped control stops. Lane centerlines, phase-aware signals, rerouting after detours and the full traffic simulation are pending Stage 5.

**Exact next step.** On “continue,” start Stage 4 with the matched camera captures, the original Reality palette, road legibility, the Data overlay and distance-based detail. Use the local PostGIS inventory as the data backend.

## Deployment decision · Laptop PostGIS

- The user selected laptop-only map storage for now. The dedicated PostgreSQL instance uses a private Unix socket and an ignored `.local-db/` directory. The web app and pipeline use separate roles. [Run commands](../../../data-pipeline/README.md)
- The laptop database has 214,514 source inventory records and the verified normalized Stage 2 release `5b376d0f5ba4f8e66f38b823`. The existing tile endpoint serves 800 lidar height corrections. The local search and driving inputs retain the bundled sources.
- The refresh workflow produces an archive artifact. The app can still use the bundled snapshot in environments with no map database URL. The editor continues to own SAM 3 geometry and review data.
- PostgreSQL backup and a configurable connection preserve the option of a later migration. The remaining source intake and A2 mirror checks are tracked in [data coverage](../../DATA_COVERAGE.md).

**Exact next step.** Continue with Stage 4's Reality palette, road legibility, Data overlay and distance-based detail using the laptop map inventory.

## RealWorld Simulation · Independent initial release

The user directed the flagship experience to a separate route and asked to preserve the original map. The former Stage 4 visual change to the existing map is outside this release. The new route has its own native Three.js scene, worker, inputs and collision state. It reads laptop PostGIS or the bundled archive, uses OpenFreeMap outside Ann Arbor, and calls the unchanged Ann Arbor routing API.

**Next step.** Continue in the independent RealWorld route with progressive tile loading along the direction of travel, then route corridors larger than the pilot scene. The [implementation guide](../../REALWORLD_SIMULATION.md) records the upstream audit and pilot limits.

## RealWorld Simulation · Neighborhood detail and streamed routes

- `e0bcead` adds mapped place labels, selection and sharper graphics on the separate RealWorld screen. The original map toolbar links to the screen next to Explore.
- The viewer now loads overlapping windows during travel and plays Ann Arbor routes beyond the starting scene. The browser completed a live 1.562 km route and verified automatic Drone loading. [Implementation and verification](../../REALWORLD_SIMULATION.md#directional-scene-loading-and-longer-routes)

**Next step.** Replace repeated whole-window reconstruction with reusable geographic mesh tiles and measure memory and handoff performance over long sessions. Keep that work in RealWorld.

## Companion apps · Local verification

- All five companion links opened in the same Chrome tab and Back returned to SherpAI. The copied apps ran together from the root launcher. The SherpAI build and all 39 regression tests passed.
- A2 confirmed-building GeoJSON imports now read sequence state correctly. All 186 frontend tests and 260 backend tests passed. Backend write tests used a disposable PostGIS database.
- CV Scan defaults to SAM 3 and shows the selected engine's failure when a model is unavailable. An uploaded test image returned a real detection response. ThermalPredict rendered a thermal image with its local checkpoint. CV Scan's Street View import requires a Google key, and SMP U-Net requires its own checkpoint.
- Traffic GeoAI serves both the analysis and contacts frontends. Radius analysis now requests mapped infrastructure in one Overpass query. A live downtown Ann Arbor check returned 116 features and 40 signals. Mirror retries still affect response time.
- NDC country selection and tool navigation have stronger text contrast. The NDC suite passed 376 unit tests and 31 browser tests, with one configured skip in each suite.

## Shared project workspace

- The five copied companion interfaces now open under SherpAI `/tools/<project>` routes with a toolbar for switching projects and returning to Map or RealWorld Simulation. The existing services remain separately runnable.
- Added a recovery panel for stopped local services. The launcher trusts only the workspace's explicit local origins by default. A2 import and NDC scan requests reached payload validation on both loopback hostnames, and both rejected an unrelated origin.
- The SherpAI production build and 40 browser regression tests passed, including phone-width workspace navigation. Companion unit, backend, and NDC browser suites passed with the two existing NDC skips.
- Live workspace checks covered the A2 editor and database panel, CV Scan and ThermalPredict image inference, Traffic GeoAI geolocation and a 116-feature Ann Arbor analysis, and NDC's Uganda home. The project stays reachable while an inference API is busy.
