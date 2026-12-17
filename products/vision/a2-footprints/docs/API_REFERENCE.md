# API reference

Shared with `docs/api-catalog.json`. Checked by `npm run docs:check`.

The browser proxies `/api` to the review service. Requests send `X-CV-Area: ann_arbor` and `X-Reviewer`.
Protected routes require `REVIEW_API_KEY` in `.env` (see [Development](DEVELOPMENT.md)).

| Method | Route | Purpose | Handler |
| --- | --- | --- | --- |
| GET | /api/health | Liveness + database readiness for the review UI. | [health](../backend/pipeline/review_api.py) |
| GET | /api/sync-state | Cheap change tokens so each open browser notices the other reviewer's edits. | [sync_state](../backend/pipeline/review_api.py) |
| GET | /api/models | List footprint models the reviewer can select in the scan UI. | [list_models](../backend/pipeline/review_api.py) |
| POST | /api/scan | Live CV scan, run on the request thread. | [scan](../backend/pipeline/review_api.py) |
| GET | /api/detections | Stored detections as GeoJSON (WGS84), filterable by review status and bbox. | [detections](../backend/pipeline/review_api.py) |
| GET | /api/detections/summary | Queue rows for one review status, without polygon geometry. | [detection_summary](../backend/pipeline/review_api.py) |
| GET | /api/detections/{det_id}/history | Everything that has ever happened to one detection, oldest first. | [detection_history](../backend/pipeline/review_api.py) |
| GET | /api/detection-events | Recent audit events across the shared Supabase detection_event table. | [detection_events](../backend/pipeline/review_api.py) |
| GET | /api/review-activity | Shared reviewer activity: building history and latest section, community, and Paint later records, with reviewer filtering and cursor pagination. | [shared_review_activity](../backend/pipeline/review_api.py) |
| GET | /api/detections/export/confirmed.gpkg | Confirmed buildings as a GeoPackage — drag into ArcGIS Pro (Add Data). | [export_confirmed_gpkg](../backend/pipeline/review_api.py) |
| GET | /api/detections/export/confirmed.gdb.zip | Confirmed buildings as a zipped File Geodatabase (Esri-native For ArcGIS). | [export_confirmed_gdb_zip](../backend/pipeline/review_api.py) |
| GET | /api/detections/export/confirmed | Confirmed buildings export with ``?format=geojson\|gpkg\|gdb``. | [export_confirmed_by_format](../backend/pipeline/review_api.py) |
| GET | /api/detections/export/confirmed.csv | Download confirmed buildings as CSV (tabular columns only, no geometry). | [export_confirmed_csv](../backend/pipeline/review_api.py) |
| POST | /api/detections/import | Import a confirmed-buildings FeatureCollection from Download JSON. | [import_confirmed](../backend/pipeline/review_api.py) |
| POST | /api/detections/{det_id}/confirm | Mark one detection as a real building (reviewer approved). | [confirm_detection](../backend/pipeline/review_api.py) |
| POST | /api/detections/{det_id}/reject | Mark one detection as a false positive (not a building). | [reject_detection](../backend/pipeline/review_api.py) |
| POST | /api/detections/{det_id}/restore | Back to pending — undoes reject / erase mistakes. | [restore_detection](../backend/pipeline/review_api.py) |
| POST | /api/detections/confirm-batch | Decide many at once. status defaults to confirmed ("Accept all"); rejected and | [confirm_batch](../backend/pipeline/review_api.py) |
| POST | /api/detections/erase | Reject explicitly selected footprints and return the audit records needed to undo the change. | [erase_selected](../backend/pipeline/review_api.py) |
| POST | /api/detections/undo-erase | Restore the prior statuses recorded by an erase without overwriting later reviewer decisions. | [undo_erased](../backend/pipeline/review_api.py) |
| POST | /api/detections/erase-circle | Reject all pending/confirmed footprints whose centroid is inside the circle. | [erase_circle](../backend/pipeline/review_api.py) |
| POST | /api/scans/{scan_id}/undo | Undo one persisted scan: drop its untouched detections and coverage footprint. | [undo_scan](../backend/pipeline/review_api.py) |
| POST | /api/paint | Click-to-segment, run on the request thread (see /api/jobs/paint). | [paint](../backend/pipeline/review_api.py) |
| POST | /api/jobs/scan | Queue a CV scan; returns immediately with a job id to poll. | [submit_scan_job](../backend/pipeline/review_api.py) |
| POST | /api/jobs/paint | Queue a click-to-segment preview; returns immediately with a job id. | [submit_paint_job](../backend/pipeline/review_api.py) |
| GET | /api/jobs/{job_id} | Poll one job. Carries the result once done, or the failure once not. | [job_status](../backend/pipeline/review_api.py) |
| DELETE | /api/jobs/{job_id} | Cancel a job that has not started yet. | [cancel_job](../backend/pipeline/review_api.py) |
| GET | /api/jobs | Recent jobs, oldest first — a queue view for the UI and for debugging. | [list_jobs](../backend/pipeline/review_api.py) |
| POST | /api/detections/manual | Persist a painted / hand-added footprint as pending (or confirmed). | [manual_detection](../backend/pipeline/review_api.py) |
| POST | /api/detections/merge | Union 2+ pending or confirmed footprints into one polygon. | [merge_detections](../backend/pipeline/review_api.py) |
| GET | /api/coverage | Union of every scanned area (GeoJSON, WGS84). | [coverage](../backend/pipeline/review_api.py) |
| GET | /api/coverage/remaining | Island minus scanned areas — the "not yet scanned" overlay. Shrinks toward | [coverage_remaining](../backend/pipeline/review_api.py) |
| GET | /api/detection-stats | Live counts for the persisted scan loop: pending / confirmed / rejected, | [detection_stats](../backend/pipeline/review_api.py) |
| GET | /api/ai-review/building-checks | Claude second-opinion verdicts on confirmed detections, joined with geometry. | [ai_building_checks](../backend/pipeline/review_api.py) |
| GET | /api/ai-review/duplicate-checks | Claude verdicts on ambiguous close-together detection pairs. | [ai_duplicate_checks](../backend/pipeline/review_api.py) |
| POST | /api/ai-review/building-checks/{det_id}/dismiss | Human disagrees with an AI not_building/uncertain flag — keep the building. | [dismiss_building_check](../backend/pipeline/review_api.py) |
| POST | /api/ai-review/duplicate-checks/dismiss | Human disagrees with a same_building/uncertain pair flag — keep both. | [dismiss_duplicate_check](../backend/pipeline/review_api.py) |
| GET | /api/candidates | Batch-pipeline candidate footprints with human review status (legacy path). | [candidates](../backend/pipeline/review_api.py) |
| POST | /api/review | Save or update a human decision on one batch-pipeline candidate. | [review](../backend/pipeline/review_api.py) |
| GET | /api/stats | Count batch-pipeline review decisions by status (legacy path). | [stats](../backend/pipeline/review_api.py) |
| GET | /api/households | The enumerated, stratified frame (Phase 4) as GeoJSON. | [households](../backend/pipeline/review_api.py) |
| GET | /api/frame-stats | Household sampling frame counts by stratum (Phase 4 summary). | [frame_stats](../backend/pipeline/review_api.py) |
| GET | /api/frame/drift | Rows from v_frame_drift — confirmed missing from frame or stale in frame. | [frame_drift](../backend/pipeline/review_api.py) |
| GET | /api/households.csv | Download the study household CSV: house id, Strata, Latitude, Longitude, additional community review, then frame_key and source. Latitude and Longitude are text. additional community review is yes only for a light-blue cell. | [households_csv](../backend/pipeline/review_api.py) |
| GET | /api/hard-fn-status | Persisted Hard-FN paint queue decisions (visited / no_structure). | [hard_fn_status_get](../backend/pipeline/review_api.py) |
| POST | /api/hard-fn-status | Save visited or no-structure marks for the hard-miss QA queue. | [hard_fn_status_post](../backend/pipeline/review_api.py) |
| GET | /api/ms-miss-status | Persisted MS-miss paint queue decisions. | [ms_miss_status_get](../backend/pipeline/review_api.py) |
| POST | /api/ms-miss-status | Save progress marks for Microsoft footprints still missing a confirmed match. | [ms_miss_status_post](../backend/pipeline/review_api.py) |
| GET | /api/grid-review/sections | Land-grid GeoJSON with human review status (pending\|complete). | [grid_review_sections](../backend/pipeline/review_api.py) |
| GET | /api/grid-review/statuses | Every non-pending cell's status, without the cell geometry. | [grid_review_statuses](../backend/pipeline/review_api.py) |
| GET | /api/grid-review/with-buildings | Land-grid cells that contain at least ``min_count`` confirmed buildings. | [grid_review_with_buildings](../backend/pipeline/review_api.py) |
| GET | /api/grid-review/summary | Counts for Grid Review Mode progress HUD. | [grid_review_summary](../backend/pipeline/review_api.py) |
| GET | /api/grid-review/next | First unreviewed land section (stable cell_id order), or done=true. | [grid_review_next](../backend/pipeline/review_api.py) |
| POST | /api/grid-review/sections/{cell_id}/complete | Mark one grid section complete and return the next unreviewed cell. | [grid_review_complete](../backend/pipeline/review_api.py) |
| POST | /api/grid-review/sections/{cell_id}/ai-reviewed | Record AI review; the existing reviewer field keeps it purple until approval. | [grid_review_ai_reviewed](../backend/pipeline/review_api.py) |
| POST | /api/grid-review/sections/{cell_id}/pending | Undo section-complete — restore pending so the cell can be reviewed again. | [grid_review_reopen](../backend/pipeline/review_api.py) |
| POST | /api/frame/rebuild | Re-run enumerate_frame so household exports match live confirmed detections. | [frame_rebuild](../backend/pipeline/review_api.py) |
| POST | /api/agent/chat | Stream an agent turn as Server-Sent Events. | [agent_chat](../backend/pipeline/agent/router.py) |
| POST | /api/agent/continue | Resume agent turn after a deferred client tool completes. | [agent_continue](../backend/pipeline/agent/router.py) |
| GET | /api/agent/session/{session_id} | Return the area-local saved chat state for restoring the browser panel. | [get_agent_session](../backend/pipeline/agent/router.py) |
| DELETE | /api/agent/session/{session_id} | Delete the requested area-local conversation. | [remove_agent_session](../backend/pipeline/agent/router.py) |
| POST | /api/agent/tools/invoke | Debug endpoint: invoke a single tool without the LLM. | [invoke_tool](../backend/pipeline/agent/router.py) |
| POST | /api/agent/confirm/{action_id} | Execute or reject a pending destructive tool. | [confirm_action](../backend/pipeline/agent/router.py) |
| POST | /api/agent/cancel/{session_id} | Cancel an in-flight agent turn. | [agent_cancel](../backend/pipeline/agent/router.py) |
| POST | /api/grid-review/sections/{cell_id}/community-flag | Mark a grid cell for community review. The map draws it yellow. Clears a previous light-blue reviewed mark. Does not change green or purple completion. | [grid_community_flag](../backend/pipeline/review_api.py) |
| POST | /api/grid-review/sections/{cell_id}/community-reviewed | Mark a cell community reviewed. The map draws it light blue. Keeps who originally flagged it. | [grid_community_reviewed](../backend/pipeline/review_api.py) |
| POST | /api/grid-review/sections/{cell_id}/community-clear | Remove the community review mark without changing grid completion. | [grid_community_clear](../backend/pipeline/review_api.py) |
| GET | /api/paint-later | List Paint-later pins. Does not start segmentation. queued still needs a run, failed can be retried, done already has a pending building. | [paint_later_list](../backend/pipeline/review_api.py) |
| POST | /api/paint-later | Save one missing-roof click with its grid cell. Does not run the model and does not change the cell color. | [paint_later_add](../backend/pipeline/review_api.py) |
| DELETE | /api/paint-later/{point_id} | Remove a Paint-later pin the reviewer no longer wants drawn. Cell status stays as it is. | [paint_later_delete](../backend/pipeline/review_api.py) |
| POST | /api/paint-later/{point_id}/save | Atomically save a queued roof as pending and close its pin. Concurrent saves and retries return the same building. | [paint_later_save](../backend/pipeline/review_api.py) |
| POST | /api/paint-later/{point_id}/result | Record that a pin was segmented into a pending building, or why it failed. Does not change grid colors. | [paint_later_result](../backend/pipeline/review_api.py) |
| GET | /api/detections/table | Returns bounded, filtered/sorted footprint metadata, count, and optimistic revision tokens without geometry. | [detection_table](../backend/pipeline/review_api.py) |
| POST | /api/detections/import-check | Snapshots existing import IDs for revision-safe replacement after explicit confirmation. | [import_revision_check](../backend/pipeline/review_api.py) |
| POST | /api/jobs/scan-grid | Background job that scans every unscanned 500 m city grid cell. | [submit_scan_grid_job](../backend/pipeline/review_api.py) |
| GET | /api/city-grid | Returns the 500 m scan grid with per-cell scan status. | [city_grid](../backend/pipeline/review_api.py) |
| GET | /api/city-grid/progress | Aggregate counts of scanned, failed, and remaining grid cells. | [city_grid_progress](../backend/pipeline/review_api.py) |
| POST | /api/city-grid/scan-next | Scan the next visible unscanned grid cell in the current map view. | [city_grid_scan_next](../backend/pipeline/review_api.py) |
| GET | /api/baseline | Microsoft baseline footprints for visual comparison. | [baseline_footprints](../backend/pipeline/review_api.py) |
| GET | /api/reference | Optional reference layer metadata for the study area. | [reference_layer](../backend/pipeline/review_api.py) |
| GET | /api/qa/candidate-missing | Baseline buildings with no overlapping confirmed detection. | [qa_candidate_missing](../backend/pipeline/review_api.py) |
| GET | /api/qa/baseline-gaps | Grid cells where baseline coverage suggests missing scans. | [qa_baseline_gaps](../backend/pipeline/review_api.py) |
| GET | /api/qa/duplicate-pairs | Confirmed detections with high overlap for human dedup review. | [qa_duplicate_pairs](../backend/pipeline/review_api.py) |
| POST | /api/detections/{det_id}/split | Split one footprint polygon along a reviewer-drawn line. | [split_detection](../backend/pipeline/review_api.py) |
| POST | /api/entrances/detect | Optional street-view entrance segmentation request. | [entrances_detect](../backend/pipeline/review_api.py) |
