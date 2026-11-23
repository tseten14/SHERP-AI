# Product roadmap: one SHERP-AI platform

This roadmap combines the founder's project references into a single web-first platform. It is a product hypothesis (A1, A5, A7). The `/platform` route is an interface preview only; it does not connect to project databases, APIs, imagery, model services, or user accounts.

## First product increment

Build an authenticated **evidence workspace** around a single project and geography. A workspace should let a user:

1. Register permitted data assets and record source, license, date, CRS, sensitivity, and retention class.
2. Select a task workflow: building/land feature review, climate and emissions exploration, energy/solar analysis, thermal-image comparison, routing/traffic review, or policy-document search.
3. Generate a versioned analysis job using a model or deterministic method behind a service boundary.
4. Inspect source layers and candidate outputs, record a human review event, and preserve uncertainty and method versions.
5. Export reviewed results with provenance and an audit summary.

The first paid pilot should be chosen after the Phase B fit screen. Until then, build only the cross-cutting primitives and interface preview; do not port every project or load private source data.

## Integration map across the supplied repositories

| Project | Platform capability | Reuse candidate | Required adaptation / boundary |
|---|---|---|---|
| `CV_Building_Footprints` | Footprint review, community review, GIS export, desktop workflow | Review state model, edit tools, format adapters, operator documentation | Preserve separate geography scopes and role-based access. Never copy household reference frames or shared-database records. |
| `CV_BuildingFootprints_A2` | New-geography scan and review | Scan job flow, PostGIS schema, batch leases, export patterns | Separate SAM worker from API; keep local DB and model weights out of the marketing repo. |
| `CV-Scan-Satellite` | Satellite segmentation, street imagery workflow, transit-entrance layers, spatial SQL lab | Detection contract, image-to-map bridge, static/demo layer pattern, optional DuckDB-WASM module | Check imagery and street-view licensing; never assume an uploaded image is georeferenced. Keep DuckDB/WASM on a separately loaded route. |
| `ndc-data-explorer` | Climate/emissions dashboards and cited policy assistant | Citation/source contract, emissions-layer adapters, module organization | Separate observed, modeled, and synthetic data. Do not import unsupported policy outputs, fake allocations, personal drafts, or credentials. |
| `Energy_Equity` | Energy burden and public-interest energy analysis | Sourced measure registry and plain-language chart pattern | The current project is an independent public-interest site. Do not copy its DTE data, public-comment mockups, or branding into SHERP-AI without permission and a fresh evidence review. |
| `solar-panel-pathways` / SolarTrace | Solar-array review and PV end-of-life analysis | Source/derived/modeled provenance labels, detection review, export workflow | Keep modeled retirement and trade flows labeled as modeled. Review imagery, data terms, and project publication rights. No invented acceptance policies or prices. |
| `thermalpredict-AI` | RGB/thermal comparison and model serving | Inference API shape, metric display, paired-image evaluation flow | Separate research model service. Never imply predicted thermal colors are actual temperatures or measurements. Keep datasets and checkpoints external. |
| `Traffic-GeoAI` | Traffic analysis and ETL explorer | Traffic analytics front-end and API boundary | Exclude the geocoded contact-list application and all personal records. Inspect the exact edge-function data contract before integration. |
| `autonomy-roadmate` | Route comparison and roadway data quality | Route profile, uncertainty/freshness scoring, report and export patterns | Sample hazards and scenario closures must remain labeled as simulation. Route assessments do not guarantee safety. |
| `I-AM-HUMAN` | Optional report-writing utility | Text review interaction pattern only | Not a core geospatial capability. Do not copy external prompt assets or imply that a style tool proves research or fact quality. |
| `Portfolio` | Public brand and founder profile reference | Content structure only | Personal portfolio content is not company proof without founder approval. |
| `pixel-perfect` | UI reference | None identified yet | Folder currently contains only Vite cache; inspect before any reuse. |

### Shared data and service model

- **Identity:** organization → workspace → member/role. APIs enforce every scope server-side. Mobile and desktop use the same identity contract; they do not keep their own authorization rules.
- **Projects and geographies:** a project has a purpose, approved area, sensitivity class, data-retention agreement, and source register. Geography selection is an explicit scope for each analysis.
- **Asset registry:** store metadata and stable object references, not every raw input in a shared database. Track license, source URL, retrieval date, CRS, resolution, and allowed use.
- **Layers and results:** separate raw/reference layers from model candidates and reviewer-confirmed features. Store model name/version, parameters, timestamp, confidence, validation status, and lineage.
- **Review events:** append-only events for confirmation, rejection, edit, merge, split, and export. Record reviewer role, timestamp, reason, and the prior state.
- **Analysis API:** asynchronous job request, status, structured result, logs, cancellation, quota, and failure reason. Model workers remain independently deployable and versioned.
- **Exports:** server-side or local adapters validate format, coordinate reference, permissions, and included records; exports include a source/method manifest.
- **Documents:** versioned document IDs and passage locators; retrieval requests retain citation links and permitted source lists.
- **Offline sync:** mobile stores an encrypted, scoped work pack and append-only outbox. On reconnect, the server checks permissions and reports edit conflicts; it never silently overwrites another reviewer's changes.

## Client sequence

### Web first

Use the web app for configuration, analysis jobs, stakeholder map review, climate/policy exploration, exports, and shared audit history. The website remains a separate public application. First build workspace permissions, the asset registry, one selected pilot workflow, and auditable review events. Do not build a generalized AI chat that can write persistent records.

### Mobile second

Use Expo/React Native or Capacitor after a pilot demonstrates field verification needs. Mobile jobs the web client cannot do as well: camera/GPS capture in an approved field workflow, offline review packs, local queued edits, low-bandwidth sync, and accessible on-site inspection. Capture only for an approved purpose; location and photo collection require consent, scope, retention rules, and data minimization.

### Desktop third

Use Tauri or Electron after pilots show a need to process large local datasets, use local model inference, or work through GIS file workflows without uploading raw files. Desktop jobs: local batch scans, large GeoPackage/File Geodatabase/Shapefile import-export, optional model runs, and controlled synchronization of reviewed outputs. Sign releases and maintain an update/security process before broad distribution.

## Build, partner, or buy

| Component | Initial view | Reason and validation |
|---|---|---|
| Basemaps | Buy/use provider or open tiles according to terms | Public site can use a stylized local SVG. A real product must test coverage, attribution, offline terms, and scale for each geography. |
| Satellite/aerial imagery | Partner or buy under explicit license | Coverage, resolution, update cadence, and derivative-data rights determine feasibility. Never assume a free display layer permits model inference or redistribution. |
| Foundation models | Buy/partner/use approved open weights behind an adapter | Compare SAM-family, specialized detectors, and human-only baselines on a permissioned test set. Record checkpoint license and version. |
| Shared review and provenance | Build | This is the cross-project layer needed for trust, QA, and handover. |
| Authentication | Buy/partner initially | Use a maintained identity provider with organization-scoped roles and multi-factor support; select after buyer security requirements are known. |
| Spatial database | Build on Postgres/PostGIS or managed compatible service | Existing CV projects already use PostGIS patterns; isolate workspaces and geography schemas, review query and backup controls. |
| Email and abuse prevention | Buy | Select provider after a domain and approved contact are available; secrets remain in hosting environment. |

## Compliance and security gates

Before production pilots: data classification and processing agreement; data/controller roles; imagery and derivative licensing; source citation and retention; least-privilege access; MFA and audit logs; encrypted transport/storage; backup/restore test; incident response contact; secure file validation and malware handling; rate limits and quotas; dependency scanning; model/data version records; export and deletion procedure; accessibility testing; and subcontractor/provider review. Public/development, private mapping, and government procurement will impose different requirements, so no certification or compliance status is implied here.

## Learning loop

Record only privacy-respecting site events: visits to capability/project pages, audience-path selection, start/completion/error for a pilot request, and consented interviews coded by theme. Analytics remain off by default. In pilots, measure data permission and preparation time, reviewer agreement, review time per candidate, false-positive/false-negative sampling, export acceptance, handover completion, and post-pilot adoption. Separate measured project outcomes from modeled or inferred metrics. After each five interviews or a completed pilot, update the assumption register, offer ranking, and next experiment; do not convert page views into demand evidence.
