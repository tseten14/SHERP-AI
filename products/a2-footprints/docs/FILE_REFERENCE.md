# File reference

Plain-language guide to every authored source file.
The in-app Docs page reads `docs/codebase-catalog.json`.
Edit that catalog, then run `npm run docs:sync`; `npm run docs:check` detects drift.

See [Architecture](ARCHITECTURE.md) for request flow and [Development](DEVELOPMENT.md) for commands.

## Browser entry and configuration

Starts the Ann Arbor workspace and shared map defaults.

| File | Purpose |
| --- | --- |
| [frontend/src/App.boot.test.tsx](../frontend/src/App.boot.test.tsx) | Checks App boot behavior, including regressions that should not return after a change. |
| [frontend/src/App.selection.test.tsx](../frontend/src/App.selection.test.tsx) | Checks App selection behavior, including regressions that should not return after a change. |
| [frontend/src/App.tsx](../frontend/src/App.tsx) | Connects the map, tool panels, building selection, shared data, imports, and exports for one area. |
| [frontend/src/AreaApp.tsx](../frontend/src/AreaApp.tsx) | Routes the workspace to the Ann Arbor schema before loading map data. |
| [frontend/src/areas.ts](../frontend/src/areas.ts) | Lists available study areas and their map, coordinate, schema, and reference-data settings. |
| [frontend/src/config.ts](../frontend/src/config.ts) | Defines shared defaults, service addresses, paths, map styling, and scan/filter settings. |
| [frontend/src/main.tsx](../frontend/src/main.tsx) | Starts the browser app, its routes, global styling, and loading screens. |
| [frontend/src/types.ts](../frontend/src/types.ts) | Defines the shapes of data passed between parts of the application so mistakes can be caught before running. |
| [frontend/src/vite-env.d.ts](../frontend/src/vite-env.d.ts) | Declares the browser build-time environment fields and Vite import support for TypeScript. |

## Browser feature logic

Coordinates scan tools, review queue, grid review, and layer state.

| File | Purpose |
| --- | --- |
| [frontend/src/hooks/useBatchScanFeed.ts](../frontend/src/hooks/useBatchScanFeed.ts) | Polls the batch-scanner progress file and updates the map as overnight work finishes. |
| [frontend/src/hooks/useCityScanProgress.ts](../frontend/src/hooks/useCityScanProgress.ts) | Polls city scan progress and retains the last result during temporary outages. |
| [frontend/src/hooks/useGridReview.test.ts](../frontend/src/hooks/useGridReview.test.ts) | Checks useGridReview behavior, including regressions that should not return after a change. |
| [frontend/src/hooks/useGridReview.ts](../frontend/src/hooks/useGridReview.ts) | Loads grid cells and their review progress, selects cells, and saves cell status changes. |
| [frontend/src/hooks/useReviewQueue.test.ts](../frontend/src/hooks/useReviewQueue.test.ts) | Checks useReviewQueue behavior, including regressions that should not return after a change. |
| [frontend/src/hooks/useReviewQueue.ts](../frontend/src/hooks/useReviewQueue.ts) | Manages pending-building review, keyboard shortcuts, optimistic decisions, and undo. |
| [frontend/src/hooks/useScanTools.test.ts](../frontend/src/hooks/useScanTools.test.ts) | Checks useScanTools behavior, including regressions that should not return after a change. |
| [frontend/src/hooks/useScanTools.ts](../frontend/src/hooks/useScanTools.ts) | Runs Square and Multi scans for review. Paint now saves confirmed roofs. Paint later queues pins for pending review. |
| [frontend/src/hooks/useSharedSync.test.ts](../frontend/src/hooks/useSharedSync.test.ts) | Checks useSharedSync behavior, including regressions that should not return after a change. |
| [frontend/src/hooks/useSharedSync.ts](../frontend/src/hooks/useSharedSync.ts) | Refreshes the browser when another reviewer changes the shared database. |
| [frontend/src/hooks/useSidebarMode.test.ts](../frontend/src/hooks/useSidebarMode.test.ts) | Checks useSidebarMode behavior, including regressions that should not return after a change. |
| [frontend/src/hooks/useSidebarMode.ts](../frontend/src/hooks/useSidebarMode.ts) | Remembers which sidebar mode is active and switches it to suit the selected tool. |

## Browser pages and map shell

Full-page views and map-adjacent UI.

| File | Purpose |
| --- | --- |
| [frontend/src/components/MapWorkspaceShell.tsx](../frontend/src/components/MapWorkspaceShell.tsx) | Arranges the map, tool tabs and collapsible workspace panels. |
| [frontend/src/components/arcgis.css](../frontend/src/components/arcgis.css) | Defines the arcgis layout, colors, typography, and responsive presentation. |
| [frontend/src/components/ArcGisGuidePage.tsx](../frontend/src/components/ArcGisGuidePage.tsx) | Explains how to load exported confirmed buildings into ArcGIS Pro. |
| [frontend/src/components/CodebaseGuide.tsx](../frontend/src/components/CodebaseGuide.tsx) | Searchable in-app catalog backed by docs/codebase-catalog.json. |
| [frontend/src/components/ConfirmDialog.test.tsx](../frontend/src/components/ConfirmDialog.test.tsx) | Checks ConfirmDialog behavior, including regressions that should not return after a change. |
| [frontend/src/components/ConfirmDialog.tsx](../frontend/src/components/ConfirmDialog.tsx) | Asks for an explicit decision before an operation changes many buildings or removes data. |
| [frontend/src/components/database.css](../frontend/src/components/database.css) | Defines the database layout, colors, typography, and responsive presentation. |
| [frontend/src/components/DatabasePage.tsx](../frontend/src/components/DatabasePage.tsx) | Displays downloadable datasets, their columns, household-frame freshness, and recent review history. |
| [frontend/src/components/documentation.css](../frontend/src/components/documentation.css) | Defines the documentation layout, colors, typography, and responsive presentation. |
| [frontend/src/components/DocumentationPage.tsx](../frontend/src/components/DocumentationPage.tsx) | Shows user and developer guides inside the browser with a table of contents. |
| [frontend/src/components/FootprintMap.selection.test.tsx](../frontend/src/components/FootprintMap.selection.test.tsx) | Checks MolokaiMap selection behavior, including regressions that should not return after a change. |
| [frontend/src/components/FootprintMap.tsx](../frontend/src/components/FootprintMap.tsx) | Draws satellite imagery, building layers, scan grid, and city-specific overlays. |
| [frontend/src/components/FootprintMap.viewport.test.tsx](../frontend/src/components/FootprintMap.viewport.test.tsx) | Checks MolokaiMap viewport behavior, including regressions that should not return after a change. |
| [frontend/src/components/Icon.tsx](../frontend/src/components/Icon.tsx) | Draws consistent button icons without depending on platform-specific emoji. |
| [frontend/src/components/MapChrome.tsx](../frontend/src/components/MapChrome.tsx) | Shows map overlays such as API connection errors, review shortcuts, and panel reopen controls. |
| [frontend/src/components/ReviewActivityPanel.test.tsx](../frontend/src/components/ReviewActivityPanel.test.tsx) | Checks reviewer filtering, live client updates, pagination, failed refreshes, and stale-response guards in the shared activity panel. |
| [frontend/src/components/ReviewActivityPanel.tsx](../frontend/src/components/ReviewActivityPanel.tsx) | Shows shared reviewer activity with a reviewer filter, live polling, and older pages; distinguishes full building history from latest saved marks. |
| [frontend/src/components/sherp/SiteHeader.tsx](../frontend/src/components/sherp/SiteHeader.tsx) | Provides the site header and navigation back to the map. |
| [frontend/src/components/sherp/Wordmark.tsx](../frontend/src/components/sherp/Wordmark.tsx) | Displays the shared workspace wordmark. |
| [frontend/src/layouts/MarketingLayout.tsx](../frontend/src/layouts/MarketingLayout.tsx) | Wraps non-map pages with the site header. |

## Map rendering helpers

Leaflet helpers for styled GeoJSON, scale bar, and navigation.

| File | Purpose |
| --- | --- |
| [frontend/src/components/map/MapNavigation.test.tsx](../frontend/src/components/map/MapNavigation.test.tsx) | Checks MapNavigation behavior, including regressions that should not return after a change. |
| [frontend/src/components/map/MapNavigation.tsx](../frontend/src/components/map/MapNavigation.tsx) | Moves the map for explicit navigation commands while keeping routine selection updates from moving the camera. |
| [frontend/src/components/map/MapScale.test.tsx](../frontend/src/components/map/MapScale.test.tsx) | Checks scale-bar creation and cleanup when the map mounts and unmounts. |
| [frontend/src/components/map/MapScale.tsx](../frontend/src/components/map/MapScale.tsx) | Adds a metric scale bar to the map for judging building size. |
| [frontend/src/components/map/StyledGeoJSON.tsx](../frontend/src/components/map/StyledGeoJSON.tsx) | Updates the appearance of existing map shapes without rebuilding the whole layer. |

## Tool and review panels

Sidebar cards for scan, review, layers, and exports.

| File | Purpose |
| --- | --- |
| [frontend/src/components/sidebar/CoveragePanel.tsx](../frontend/src/components/sidebar/CoveragePanel.tsx) | Summarizes scan coverage and the amount of work still remaining. |
| [frontend/src/components/sidebar/DuplicateReviewPanel.tsx](../frontend/src/components/sidebar/DuplicateReviewPanel.tsx) | Finds overlapping confirmed pairs in the current map view for merge review. |
| [frontend/src/components/sidebar/EditFootprintsPanel.test.tsx](../frontend/src/components/sidebar/EditFootprintsPanel.test.tsx) | Checks EditFootprintsPanel behavior, including regressions that should not return after a change. |
| [frontend/src/components/sidebar/EditFootprintsPanel.tsx](../frontend/src/components/sidebar/EditFootprintsPanel.tsx) | Shows selected buildings and provides merge, delete, and clear-selection controls. |
| [frontend/src/components/sidebar/GridCellPicker.test.tsx](../frontend/src/components/sidebar/GridCellPicker.test.tsx) | Checks GridCellPicker behavior, including regressions that should not return after a change. |
| [frontend/src/components/sidebar/GridCellPicker.tsx](../frontend/src/components/sidebar/GridCellPicker.tsx) | Jumps to a saved grid cell using its row/column identifier. |
| [frontend/src/components/sidebar/GridReviewActionsPanel.tsx](../frontend/src/components/sidebar/GridReviewActionsPanel.tsx) | Marks the selected cell purple (AI reviewed), green (approved), yellow (needs community review), or light blue (community reviewed). |
| [frontend/src/components/sidebar/GridReviewPanel.test.tsx](../frontend/src/components/sidebar/GridReviewPanel.test.tsx) | Checks GridReviewPanel behavior, including regressions that should not return after a change. |
| [frontend/src/components/sidebar/GridReviewPanel.tsx](../frontend/src/components/sidebar/GridReviewPanel.tsx) | Shows green, purple, yellow, and light-blue counts, plus cell navigation and a shortcut to the section actions. |
| [frontend/src/components/sidebar/JobsStrip.tsx](../frontend/src/components/sidebar/JobsStrip.tsx) | Lists active scan/paint jobs and offers cancellation for queued work. |
| [frontend/src/components/sidebar/LayersExportPanel.tsx](../frontend/src/components/sidebar/LayersExportPanel.tsx) | Controls visible layers, including manually added roofs waiting for approval, plus grid review, imports, and downloads. |
| [frontend/src/components/sidebar/ReviewQueuePanel.tsx](../frontend/src/components/sidebar/ReviewQueuePanel.tsx) | Shows pending buildings, review decisions, sorting, focus, and review history. |
| [frontend/src/components/sidebar/ScanToolsPanel.tsx](../frontend/src/components/sidebar/ScanToolsPanel.tsx) | Shows Paint now, Paint later, and the other map tools, plus placed pins, busy messages, and failed-save retry controls. |
| [frontend/src/components/sidebar/SidebarModeTabs.tsx](../frontend/src/components/sidebar/SidebarModeTabs.tsx) | Switches the left sidebar between Scan, Review, and Layers. |
| [frontend/src/components/sidebar/StudyLayersPanel.tsx](../frontend/src/components/sidebar/StudyLayersPanel.tsx) | Toggles city scan grid, baseline, and QA overlays on the map. |

## Browser API and data helpers

HTTP clients, geometry helpers, and export/import utilities.

| File | Purpose |
| --- | --- |
| [frontend/src/lib/apiClient.test.ts](../frontend/src/lib/apiClient.test.ts) | Checks apiClient behavior, including regressions that should not return after a change. |
| [frontend/src/lib/apiClient.ts](../frontend/src/lib/apiClient.ts) | Adds the study-area and reviewer headers to requests and translates failures into readable messages. |
| [frontend/src/lib/circleSelect.test.ts](../frontend/src/lib/circleSelect.test.ts) | Checks that each part of a multi-part footprint can be lassoed on its own. |
| [frontend/src/lib/circleSelect.ts](../frontend/src/lib/circleSelect.ts) | Checks which building outlines intersect the circle drawn for multi-selection. |
| [frontend/src/lib/confirmedExport.test.ts](../frontend/src/lib/confirmedExport.test.ts) | Checks confirmedExport behavior, including regressions that should not return after a change. |
| [frontend/src/lib/confirmedExport.ts](../frontend/src/lib/confirmedExport.ts) | Converts confirmed footprints to the stable fields used by downloads and dataset previews. |
| [frontend/src/lib/detectionsApi.paint.test.ts](../frontend/src/lib/detectionsApi.paint.test.ts) | Checks detectionsApi paint behavior, including regressions that should not return after a change. |
| [frontend/src/lib/detectionsApi.test.ts](../frontend/src/lib/detectionsApi.test.ts) | Checks detectionsApi behavior, including regressions that should not return after a change. |
| [frontend/src/lib/detectionsApi.ts](../frontend/src/lib/detectionsApi.ts) | Calls building, paint, edit, coverage, and export endpoints; Paint retries a lost preview ticket once. |
| [frontend/src/lib/eraseSafety.test.ts](../frontend/src/lib/eraseSafety.test.ts) | Checks eraseSafety behavior, including regressions that should not return after a change. |
| [frontend/src/lib/exportSchemas.ts](../frontend/src/lib/exportSchemas.ts) | Explains each exported column and generates downloadable field dictionaries. |
| [frontend/src/lib/footprintMetrics.test.ts](../frontend/src/lib/footprintMetrics.test.ts) | Tests spherical measurements and invalid footprint geometry. |
| [frontend/src/lib/footprintMetrics.ts](../frontend/src/lib/footprintMetrics.ts) | Measures polygon area and perimeter, subtracting courtyard area while counting interior boundaries. |
| [frontend/src/lib/geo.ts](../frontend/src/lib/geo.ts) | Converts scan distances and map bounds between meters and longitude/latitude. |
| [frontend/src/lib/gridCellStyle.test.ts](../frontend/src/lib/gridCellStyle.test.ts) | Checks grid-cell colors and selected-cell transparency across review states. |
| [frontend/src/lib/gridCellStyle.ts](../frontend/src/lib/gridCellStyle.ts) | Paints a scanned cell green, purple, yellow, or light blue, and clears the fill when the Select tool is inspecting it. |
| [frontend/src/lib/gridReviewApi.test.ts](../frontend/src/lib/gridReviewApi.test.ts) | Checks gridReviewApi behavior, including regressions that should not return after a change. |
| [frontend/src/lib/gridReviewApi.ts](../frontend/src/lib/gridReviewApi.ts) | Calls the section-review endpoints and translates database progress into grid states. |
| [frontend/src/lib/importConfirmedGeoJSON.test.ts](../frontend/src/lib/importConfirmedGeoJSON.test.ts) | Checks importConfirmedGeoJSON behavior, including regressions that should not return after a change. |
| [frontend/src/lib/importConfirmedGeoJSON.ts](../frontend/src/lib/importConfirmedGeoJSON.ts) | Validates imported confirmed-building files and preserves database building identifiers. |
| [frontend/src/lib/jobsApi.test.ts](../frontend/src/lib/jobsApi.test.ts) | Checks jobsApi behavior, including regressions that should not return after a change. |
| [frontend/src/lib/jobsApi.ts](../frontend/src/lib/jobsApi.ts) | Submits slow jobs, polls their tickets, reports progress, and handles lost, failed, or cancelled jobs. |
| [frontend/src/lib/layerScope.test.ts](../frontend/src/lib/layerScope.test.ts) | Checks layerScope behavior, including regressions that should not return after a change. |
| [frontend/src/lib/layerScope.ts](../frontend/src/lib/layerScope.ts) | Chooses between loading the full building layer and loading only the current map view. |
| [frontend/src/lib/loadGeoJSON.ts](../frontend/src/lib/loadGeoJSON.ts) | Loads static reference layers and falls back gracefully if a file is unavailable. |
| [frontend/src/lib/mapStyleTouch.test.ts](../frontend/src/lib/mapStyleTouch.test.ts) | Checks mapStyleTouch behavior, including regressions that should not return after a change. |
| [frontend/src/lib/mapStyleTouch.ts](../frontend/src/lib/mapStyleTouch.ts) | Finds only the shapes whose selection/review styling needs to change. |
| [frontend/src/lib/paintLaterApi.ts](../frontend/src/lib/paintLaterApi.ts) | Saves, lists, and closes Paint-later roof pins. Does not start segmentation or change a cell's color. |
| [frontend/src/lib/reviewApi.ts](../frontend/src/lib/reviewApi.ts) | Calls the older candidate-review and household-frame endpoints. |
| [frontend/src/lib/reviewerId.test.ts](../frontend/src/lib/reviewerId.test.ts) | Checks reviewerId behavior, including regressions that should not return after a change. |
| [frontend/src/lib/reviewerId.ts](../frontend/src/lib/reviewerId.ts) | Stores a local reviewer label and attaches it to changes so the audit trail can identify the actor. |
| [frontend/src/lib/reviewQueue.test.ts](../frontend/src/lib/reviewQueue.test.ts) | Checks reviewQueue behavior, including regressions that should not return after a change. |
| [frontend/src/lib/reviewQueue.ts](../frontend/src/lib/reviewQueue.ts) | Calculates queue transitions without involving the browser, network, or database. |
| [frontend/src/lib/scanApi.ts](../frontend/src/lib/scanApi.ts) | Submits scan jobs and returns new footprints for review. |

## Optional browser chat

Natural-language agent UI and map action bridge.

| File | Purpose |
| --- | --- |
| [frontend/src/agent/agent.test.ts](../frontend/src/agent/agent.test.ts) | Checks agent behavior, including regressions that should not return after a change. |
| [frontend/src/agent/AgentActionsProvider.tsx](../frontend/src/agent/AgentActionsProvider.tsx) | Makes the map actions available to the chat panel through React context. |
| [frontend/src/agent/AgentActivityFeed.tsx](../frontend/src/agent/AgentActivityFeed.tsx) | Displays the agent action history and lets readers collapse it. |
| [frontend/src/agent/AgentConfirmCard.tsx](../frontend/src/agent/AgentConfirmCard.tsx) | Displays an agent operation that is waiting for the reviewer to approve or reject it. |
| [frontend/src/agent/agentContext.ts](../frontend/src/agent/agentContext.ts) | Builds the map snapshot sent with a chat request, including selected buildings and active tools. |
| [frontend/src/agent/AgentInput.tsx](../frontend/src/agent/AgentInput.tsx) | Handles typed chat requests, suggested prompts, sending, and stopping a response. |
| [frontend/src/agent/agentMarkdown.tsx](../frontend/src/agent/agentMarkdown.tsx) | Safely displays the supported basic formatting inside assistant messages. |
| [frontend/src/agent/AgentMessageList.tsx](../frontend/src/agent/AgentMessageList.tsx) | Shows conversation messages, streaming text, and pending action confirmations. |
| [frontend/src/agent/AgentPanel.tsx](../frontend/src/agent/AgentPanel.tsx) | Connects the chat display to the latest map context and available map actions. |
| [frontend/src/agent/agentStorage.ts](../frontend/src/agent/agentStorage.ts) | Saves and restores the chat session identifier in browser storage. |
| [frontend/src/agent/suggestedPrompts.ts](../frontend/src/agent/suggestedPrompts.ts) | Provides example questions and requests for the optional agent panel. |
| [frontend/src/agent/types.ts](../frontend/src/agent/types.ts) | Defines the shapes of data passed between parts of the application so mistakes can be caught before running. |
| [frontend/src/agent/useAgentActions.ts](../frontend/src/agent/useAgentActions.ts) | Translates agent requests into the same guarded map operations used by the visible controls. |
| [frontend/src/agent/useAgentChat.cancel.test.ts](../frontend/src/agent/useAgentChat.cancel.test.ts) | Checks useAgentChat cancel behavior, including regressions that should not return after a change. |
| [frontend/src/agent/useAgentChat.ts](../frontend/src/agent/useAgentChat.ts) | Reads streaming chat events, runs client map tools, resumes the conversation, and handles cancellation. |

## Agent backend

OpenAI/Anthropic tool-calling session handler.

| File | Purpose |
| --- | --- |
| [backend/pipeline/agent/__init__.py](../backend/pipeline/agent/__init__.py) | Marks this folder as a Python package and exposes its public entry points. |
| [backend/pipeline/agent/executor.py](../backend/pipeline/agent/executor.py) | Checks an agent tool request, protects writes, and runs database tools or returns a browser map action. |
| [backend/pipeline/agent/llm_anthropic.py](../backend/pipeline/agent/llm_anthropic.py) | Adapts the optional Anthropic fallback provider to the common agent conversation format. |
| [backend/pipeline/agent/llm.py](../backend/pipeline/agent/llm.py) | Converts provider messages/tool calls into the common conversation format; OpenAI is the primary adapter. |
| [backend/pipeline/agent/prompts.py](../backend/pipeline/agent/prompts.py) | Builds agent instructions using available tools and the current map context. |
| [backend/pipeline/agent/router.py](../backend/pipeline/agent/router.py) | Exposes agent streaming endpoints and manages tool execution, confirmation, continuation, and cancellation. |
| [backend/pipeline/agent/schemas.py](../backend/pipeline/agent/schemas.py) | Validates chat requests, map snapshots, tool results, and saved agent session records. |
| [backend/pipeline/agent/session.py](../backend/pipeline/agent/session.py) | Caches chat sessions and persists them in the correct area schema with pending actions and cancellation state. |
| [backend/pipeline/agent/tools.py](../backend/pipeline/agent/tools.py) | Defines agent tool names, input schemas, and which actions run on the server or in the browser. |

## Review API and persistence

FastAPI routes, PostGIS writes, and CV model adapters.

| File | Purpose |
| --- | --- |
| [backend/pipeline/ai_review.py](../backend/pipeline/ai_review.py) | Shared Claude vision helpers for building and duplicate QA scripts. |
| [backend/pipeline/ai_triage.py](../backend/pipeline/ai_triage.py) | Offline batch: Claude second opinion on confirmed detections. |
| [backend/pipeline/api_security.py](../backend/pipeline/api_security.py) | Checks API keys, area names, allowed origins, request sizes, and per-client rate limits. |
| [backend/pipeline/areas.py](../backend/pipeline/areas.py) | Lists available study areas and their map, coordinate, schema, and reference-data settings. |
| [backend/pipeline/attribute_table.py](../backend/pipeline/attribute_table.py) | Queries bounded metadata/counts and checks row revisions under transaction locks. |
| [backend/pipeline/city_geometry.py](../backend/pipeline/city_geometry.py) | Ann Arbor boundary, metric projection, and grid cell math. |
| [backend/pipeline/city_scan.py](../backend/pipeline/city_scan.py) | Iterates 500 m grid cells and persists SAM 3 scan results into PostGIS. |
| [backend/pipeline/config.py](../backend/pipeline/config.py) | Defines shared defaults, service addresses, paths, map styling, and scan/filter settings. |
| [backend/pipeline/db.py](../backend/pipeline/db.py) | Opens pooled Postgres connections, binds each request to its area, and blocks writes to unintended local copies. |
| [backend/pipeline/dedup_confirmed.py](../backend/pipeline/dedup_confirmed.py) | Offline duplicate detection merge and Claude pair review. |
| [backend/pipeline/enumerate_frame.py](../backend/pipeline/enumerate_frame.py) | Builds the household frame, keeps house ids stable and non-geographic, and marks whether each building sits in a community-reviewed cell. |
| [backend/pipeline/export_confirmed.py](../backend/pipeline/export_confirmed.py) | GeoPackage, GDB, GeoJSON, and CSV export writers used by the API. |
| [backend/pipeline/grid_cells.py](../backend/pipeline/grid_cells.py) | Creates the shared row/column grid and locates coordinates within its cells. |
| [backend/pipeline/imagery.py](../backend/pipeline/imagery.py) | Fetches NAIP/Esri imagery crops clipped to the city boundary for scanning. |
| [backend/pipeline/import_confirmed.py](../backend/pipeline/import_confirmed.py) | Validates and merges uploaded confirmed-building GeoJSON. |
| [backend/pipeline/job_queue.py](../backend/pipeline/job_queue.py) | Runs scan/paint work in background threads, limits queue size, and retains results temporarily in memory. |
| [backend/pipeline/models/__init__.py](../backend/pipeline/models/__init__.py) | Marks this folder as a Python package and exposes its public entry points. |
| [backend/pipeline/models/base.py](../backend/pipeline/models/base.py) | Defines the shared model input/output contract and converts pixel outlines into map coordinates. |
| [backend/pipeline/models/cvscan_remote.py](../backend/pipeline/models/cvscan_remote.py) | Sends images to the separate model service and parses its detected outlines. |
| [backend/pipeline/models/registry.py](../backend/pipeline/models/registry.py) | Maps model names to their adapters; the visible map uses SAM 3 and alternate adapters remain registered. |
| [backend/pipeline/review_activity.py](../backend/pipeline/review_activity.py) | Reads shared building audit history and latest section, community, and Paint later records with reviewer filtering and cursor pagination. |
| [backend/pipeline/review_api.py](../backend/pipeline/review_api.py) | Defines the web endpoints for health, scans, paint, review, grid progress, exports, and frame rebuilds. |
| [backend/pipeline/scan_store.py](../backend/pipeline/scan_store.py) | Saves scans and review decisions, keeps audit history, prevents duplicates, and calculates coverage/statistics. |

## Backend tests

pytest modules guarding API, scans, exports, and safety rules.

| File | Purpose |
| --- | --- |
| [backend/pipeline/tests/__init__.py](../backend/pipeline/tests/__init__.py) | Marks this folder as a Python package and exposes its public entry points. |
| [backend/pipeline/tests/conftest.py](../backend/pipeline/tests/conftest.py) | Creates a uniquely named test schema, resets data between tests, and refuses non-local database targets. |
| [backend/pipeline/tests/helpers.py](../backend/pipeline/tests/helpers.py) | Creates small reproducible building geometries and test database rows. |
| [backend/pipeline/tests/test_agent_continue.py](../backend/pipeline/tests/test_agent_continue.py) | Checks agent continue behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_agent_tools.py](../backend/pipeline/tests/test_agent_tools.py) | Checks agent tools behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_ai_qa_sql.py](../backend/pipeline/tests/test_ai_qa_sql.py) | Checks that offline QA reads and writes PostGIS instead of leftover SQLite statements. |
| [backend/pipeline/tests/test_ann_arbor.py](../backend/pipeline/tests/test_ann_arbor.py) | Backend integration/unit test module. |
| [backend/pipeline/tests/test_api_security.py](../backend/pipeline/tests/test_api_security.py) | Checks api security behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_data_safety.py](../backend/pipeline/tests/test_data_safety.py) | Checks data safety behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_db_errors.py](../backend/pipeline/tests/test_db_errors.py) | Checks db errors behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_detection_audit.py](../backend/pipeline/tests/test_detection_audit.py) | Checks detection audit behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_detection_cache.py](../backend/pipeline/tests/test_detection_cache.py) | Checks that cached footprint outlines refresh after geometry or status changes, repeated transaction edits, rollbacks, and reused detection IDs. |
| [backend/pipeline/tests/test_detection_summary.py](../backend/pipeline/tests/test_detection_summary.py) | Checks detection summary behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_enumerate_overlap.py](../backend/pipeline/tests/test_enumerate_overlap.py) | Checks enumerate overlap behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_export_confirmed_csv.py](../backend/pipeline/tests/test_export_confirmed_csv.py) | Checks export confirmed csv behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_export_confirmed_gdb.py](../backend/pipeline/tests/test_export_confirmed_gdb.py) | Checks export confirmed gdb behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_frame_and_audit_api.py](../backend/pipeline/tests/test_frame_and_audit_api.py) | Checks frame and audit api behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_frame_stability.py](../backend/pipeline/tests/test_frame_stability.py) | Checks frame stability behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_grid_cells.py](../backend/pipeline/tests/test_grid_cells.py) | Checks grid cells behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_grid_review.py](../backend/pipeline/tests/test_grid_review.py) | Checks grid review behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_import_confirmed.py](../backend/pipeline/tests/test_import_confirmed.py) | Checks import confirmed behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_job_queue.py](../backend/pipeline/tests/test_job_queue.py) | Checks job queue behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_merge_status_guard.py](../backend/pipeline/tests/test_merge_status_guard.py) | Checks merge status guard behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_paint_later.py](../backend/pipeline/tests/test_paint_later.py) | Checks that a Paint-later pin can be saved and closed without changing a cell's green or light-blue status. |
| [backend/pipeline/tests/test_scan_store_accuracy.py](../backend/pipeline/tests/test_scan_store_accuracy.py) | Checks scan store accuracy behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_shared_database.py](../backend/pipeline/tests/test_shared_database.py) | Checks shared database behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_stats_performance.py](../backend/pipeline/tests/test_stats_performance.py) | Checks stats performance behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_tag_multipolygon.py](../backend/pipeline/tests/test_tag_multipolygon.py) | Checks tag multipolygon behavior, including regressions that should not return after a change. |
| [backend/pipeline/tests/test_undo_scan.py](../backend/pipeline/tests/test_undo_scan.py) | Checks undo scan behavior, including regressions that should not return after a change. |

## SAM 3 model service

Separate process that runs SAM 3 inference on imagery crops.

| File | Purpose |
| --- | --- |
| [backend/model_service/app.py](../backend/model_service/app.py) | SAM 3 model worker module. |
| [backend/model_service/sam3_service.py](../backend/model_service/sam3_service.py) | SAM 3 model worker module. |
| [backend/model_service/test_streetview_entrances.py](../backend/model_service/test_streetview_entrances.py) | Tests the shared SAM 3 worker’s street imagery entrance detection. |

## Scripts and operations

Development launchers, database tools, scans, and QA.

| File | Purpose |
| --- | --- |
| [frontend/qa/mobile-panels.mjs](../frontend/qa/mobile-panels.mjs) | Checks mobile panel layout against a preview of the built frontend. |
| [scripts/checks/check_history.py](../scripts/checks/check_history.py) | Scans git history for forbidden blobs and possible credentials. |
| [scripts/checks/sync_codebase_docs.mjs](../scripts/checks/sync_codebase_docs.mjs) | Keeps FILE_REFERENCE.md and API_REFERENCE.md aligned with JSON catalogs. |
| [scripts/data/export_dataset.py](../scripts/data/export_dataset.py) | Exports confirmed footprints to GeoJSON, GPKG, or CSV without the UI. |
| [scripts/data/fetch_baseline.py](../scripts/data/fetch_baseline.py) | Downloads Microsoft building footprints for baseline comparison. |
| [scripts/data/fetch_boundary.py](../scripts/data/fetch_boundary.py) | Downloads Census TIGER and writes the city boundary GeoJSON. |
| [scripts/database/backup_database.py](../scripts/database/backup_database.py) | Creates a compressed backup of the local ann_arbor database. |
| [scripts/database/local_postgres.py](../scripts/database/local_postgres.py) | Starts and manages the project-owned local PostgreSQL + PostGIS instance. |
| [scripts/database/migrate_database.py](../scripts/database/migrate_database.py) | Applies Supabase SQL migrations to a hosted database. |
| [scripts/dev/dev-model.sh](../scripts/dev/dev-model.sh) | Starts the local SAM 3 Uvicorn worker with MPS-friendly defaults. |
| [scripts/dev/dev.sh](../scripts/dev/dev.sh) | Starts local Postgres, review API, SAM 3 worker, and Vite dev server. |
| [scripts/dev/setup.sh](../scripts/dev/setup.sh) | Creates Python venv, installs pipeline deps, and runs npm ci for the frontend. |
| [scripts/dev/test-backend.sh](../scripts/dev/test-backend.sh) | Runs pytest against backend/pipeline/tests. |
| [scripts/lib/load_env.sh](../scripts/lib/load_env.sh) | Sources repo-root .env for maintenance shell scripts. |
| [scripts/load_settings.py](../scripts/load_settings.py) | Loads .env and adds backend/pipeline to sys.path for nested CLI scripts. |
| [scripts/qa/run_ai_qa.sh](../scripts/qa/run_ai_qa.sh) | Runs dedup_confirmed.py then ai_triage.py for offline Claude QA. |
| [scripts/scan/scan_city.py](../scripts/scan/scan_city.py) | CLI for sample cells, baseline-gap rescan, or operator-approved full-city scan. |

## Database schema

SQL migrations and reviewer-role grants for hosted Postgres.

| File | Purpose |
| --- | --- |
| [supabase/migrations/20261122232428_ann_arbor_footprints.sql](../supabase/migrations/20261122232428_ann_arbor_footprints.sql) | Defines the a2_footprints PostGIS schema for Ann Arbor. |
| [supabase/reviewer_role.sql](../supabase/reviewer_role.sql) | Project source for reviewer_role.sql. |

## Frontend build and styling

Global CSS, Vite config, and test setup.

| File | Purpose |
| --- | --- |
| [frontend/src/index.css](../frontend/src/index.css) | Global styles for the review workspace, map overlays, and sidebar. |
| [frontend/src/styles/map-shell.css](../frontend/src/styles/map-shell.css) | Sizes the workspace header, tool panel, map and agent. |
| [frontend/src/styles/scan-tools.css](../frontend/src/styles/scan-tools.css) | Styles scan controls and the footprint editor. |
| [frontend/src/styles/sherp-global.css](../frontend/src/styles/sherp-global.css) | Applies shared typography and colors across workspace pages. |
| [frontend/src/styles/sherp-panels.css](../frontend/src/styles/sherp-panels.css) | Styles tool, editor and agent panels. |
| [frontend/src/test/setup.ts](../frontend/src/test/setup.ts) | Vitest DOM setup shared by frontend unit tests. |
| [frontend/vite.config.ts](../frontend/vite.config.ts) | Vite dev server, API proxy to port 8011, and Vitest configuration. |
