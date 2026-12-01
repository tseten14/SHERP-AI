# SHERP-AI plan

## Product direction

**SHERP-AI brings geospatial AI, climate and energy analysis, routing, and policy-data tools into one reviewable workspace.** The site is the first public surface. The product app should converge the existing project workflows through shared identity, geography, evidence, review, and export contracts. This direction is an assumption (A1) until user workflows confirm the common jobs.

## Site map

- Home
- Work: climate policy explorer; building-footprint gap review; RGB-to-thermal research; satellite scanning engine; Ann Arbor workflow in development
- Six capabilities: computer-vision gap filling; grid and energy analysis; emissions/MRV; policy applications; cited policy assistants; geospatial data quality
- Audience pages: public/development; private geospatial; government/energy
- Approach and trust; Insights; About; Request a pilot; Privacy; Terms; Accessibility
- Traffic/routing and SolarTrace are described from local project READMEs; personal records, live data, source-system credentials, and unreviewed third-party assets remain excluded.

## Milestones

1. **M1 foundation:** monorepo, tokens, site shell, themes, shared package contracts, i18n scaffolding.
2. **M2 Home:** clear positioning and accessible map-reveal moment.
3. **M3 proof:** case studies/capability pages with limitations, honest status, and safe demonstrations.
4. **M4 content:** capabilities, audience pages, trust, about, draft insights.
5. **M5 contact and metadata:** form, SEO, privacy, responsive/reduced-motion/accessibility/performance checks.
6. **M6 handoff:** build, lint, browser audit where available, documentation, gaps and roadmap.

## Proof matrix

| Project | Offer area(s) proven | Buyer types | Strongest supplied evidence | Missing | Publication permission | Next proof |
|---|---|---|---|---|---|---|
| Climate policy explorer | Policy assistant; MRV-adjacent dashboard; 3D map | Public/development, government, private craft | Full-stack React/FastAPI, Climate TRACE integration, grounded assistant described; demo and prototype status supplied | approved bio, public capture, metrics, quoted approval | Project facts supplied; organization names/marks and quotes not cleared | public walkthrough showing source passage and answer |
| Building-footprint gap review | CV gap filling; GIS interoperability | Public/development, private | complete island scan; QA of several thousand confirmed detections; review states/tools/exports | approved geography, imagery rights, independent accuracy | project description supplied; geometry and collaborator naming require review | cleared before/after geometry plus QA method |
| Satellite scanning engine | CV segmentation and export workflow | Private, public/development | SAM 3 mapping app, scan-on-pan workflow and CSV export | licensed imagery and capture approval | tool page only; company unnamed | licensed sample demo |
| Ann Arbor workflow | Repeatable CV pipeline | Private, public/development | retargeted workflow in development, PostGIS/React/FastAPI source README | current results, public geometry approvals | in-development status supplied; no counts | reproducibility and data QA note |
| RGB-to-thermal research | Energy/climate ML; generated imagery | Government/energy, private R&D | conditional image translation model, PSNR/SSIM/LPIPS; competition/preprint facts in brief | approved wording, author names, image license, metrics context | recognition and publication held pending approval | cleared pair with limits and metrics note |
| Traffic and routing work | Routing; mobility; traffic analysis | Private mapping, public infrastructure | React traffic SPA, Supabase-backed OSM analysis; separate route-assessment app uses OSM/OSRM; sample hazards/scores are labeled | exact relationship among repos, current status, data/license, proof of results | public project page uses README facts; personal contact-list functionality and records excluded | validate route/workflow claims and clear map data license |
| SolarTrace | Grid/solar data; PV end-of-life; CV detection | Government/energy, public/development | README describes source/derived/modeled data distinctions, SAM 3 detection and human review; modeled tonnage and routes explicitly labeled | current source freshness, imagery/data rights, validation of estimates | public page uses README facts; no affiliations or third-party claims | source provenance/assumption audit and cleared demo |

## Companion modules

SherpAI ships integrated companions under `products/`. They are first-party code in this repository—not live dependencies on other checkouts. Use this map when aligning shared contracts or planning new cross-tool features:

| Module (`products/…`) | Capability | Integration boundary |
|---|---|---|
| `ndc-data-explorer` | Climate dashboard, policy documents, citations, map layers | API/data provenance; exclude unverified/sample allocations from public claims |
| `a2-footprints`, `cv-scan-satellite` | Detection/review/export workflow, map layers, vision API | Shared detection schema and geography permission; never copy household frames or model weights |
| `thermalpredict-ai` | Thermal inference API and comparison workflow | Separate model-serving service, cleared imagery and research claims |
| `traffic-geoai` | Traffic analytics and routing context | Keep route scores/hazards labeled as sample/simulation; exclude contact-list application/data |
| `autonomy-roadmate` | Route comparison and roadway data quality | Sample/simulation labels; exclude personal records from shared workspaces |

Case-study or roadmap items not yet under `products/` (for example solar-pathways or energy-equity prototypes) stay **out of scope** for the default dev stack until their code is merged here. Do not wire the site to external repos for those features.

## Shared contracts

- `Workspace`: organization, member, role, project, geography, data classification.
- `Asset`: URI/reference, format, CRS, license, provenance, sensitivity, retention class.
- `Layer`: source, model/version, timestamp, confidence/uncertainty, geometry and review state.
- `ReviewEvent`: actor role, action, reason, prior/new state, timestamp, evidence reference.
- `ExportJob`: selected layer/version, format, CRS, filters, scope, audit record.
- `Citation`: document/source ID, version, locator/passage, retrieval timestamp.

These contracts are proposals (A5), not compatible with all current app schemas yet. Map the source implementations before migrations.

## What the first product app should not do

Do not consolidate all runtimes into one server or copy all repositories wholesale. Avoid loading model weights in the browser, mixing raw household/contact datasets into general workspaces, or letting a generative assistant directly change persistent records without an explicit review action. Keep mobile capture and desktop bulk workflows in the architecture but defer implementation until pilot workflows validate their need.

## Anticipated extension points

- Offline storage: client-side outbox and scoped offline packs for field review; sync through conflict-aware API events.
- File imports/exports: isolated job service and format adapters for GeoJSON, GeoPackage, File Geodatabase, Shapefile, CSV, and XLSX; validate CRS and file safety.
- Authentication: organization and role membership in shared identity; each API enforces workspace/project/geography scope.
- Model serving: versioned asynchronous jobs with input-license checks, resource quotas, provenance, confidence, and human-review queues.
- Mobile: field review, GPS/photo capture only for user-authorized contexts, offline queues and low-bandwidth maps.
- Desktop: large local datasets, GIS file workflow, batch processing, optional local model inference.
