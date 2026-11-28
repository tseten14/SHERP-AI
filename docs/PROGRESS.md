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

[Street before](screens/stage-1-street-before.png) · [Street after](screens/stage-1-street-after.png). The camera pitch changes the extent in view. These are single runs of the same input sequence. They establish a local baseline for the vehicle and graphics stages. Cross-device 60 fps and input-to-pixel budgets remain to be measured.

The South Main to Hill Street drive used live Valhalla at 1×. The turn cue appeared 164 m before the turn, the car projected inside the viewport in all 1,776 samples, and the exit street was visible. The p95 frame interval was 16.8 ms, peak bearing change was 0.79°, and the benchmark recorded zero sharp building-count drops. Additional browser checks exercised Explore layer toggles, Street acceleration, 2D/3D and both Labs tabs. The suite also covered Game Mode scanner/collection state and WebGL recovery.

### Open issues and planned work

- The bundled city archive includes OSM, city trees, city parks and 552 EPA facilities. FEMA and Overture Places import paths exist but their records are absent from this release. The Overture credits URL lacks a page. Stage 2 should generate credits from the published manifest and contributor notices.
- Of 50,675 building features in the zoom-16 snapshot, 89 have explicit OSM heights, 2,907 use levels and 47,679 use area estimates. Survey-grade heights, lidar enrichment and a versioned hosted publication are pending.
- The legacy importer deletes and reloads selected source rows. Confirm the hosted Supabase project reference and audited mirror input before publication. The map-side SAM 3 mirror remains planned. A2 is the editing authority.
- The prior separate A2 baseline at `3ba3a82` had 182 passing tests and two known non-blockers. The square scan selector matched both **Scan Grid** and **Scan square**. The network failure assertion expected “Failed to fetch” after the wrapper adopted a friendlier message.
- The original GLB, fixed-timestep vehicle dynamics, default Reality style and runtime budgets remain future-stage deliverables.

**Exact next step.** On “continue,” re-read this log and prepare the Stage 2 plan for height-first ingestion, source licenses and provenance, coverage reporting, tile serving, and safe hosted publication. Present that plan for approval before implementation.
