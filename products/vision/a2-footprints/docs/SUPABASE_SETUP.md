# Future Supabase migration

The app currently uses local PostgreSQL. These steps are for a future, deliberate move to a dedicated Supabase project. Create a backup with `.venv/bin/python scripts/database/backup_database.py` while the local database is active. Plan and verify the restore to the new hosted database before switching the app over. Preserve the source PostgreSQL database during the cutover and check footprint, review event, baseline and scan cell counts after the restore.

1. Create a new private-workflow project named `ann-arbor-footprints` in the Supabase dashboard. Select a free plan if available, assign a strong database password, and keep the project separate from other footprint databases. If the dashboard shows a charge, stop for approval before making the project.
2. Open the project’s **Connect** panel and copy the **Session pooler** URI. Replace the password placeholder with the URL-encoded database password. Use **Project Settings** to obtain the HTTPS project URL and the matching project reference. For an IPv6-capable runner the Direct URL also works.
3. Copy `.env.example` to `.env` in this app. Set `DATABASE_MODE=supabase` and enter `SUPABASE_URL` and `SUPABASE_DB_URL`. The API and the CLI operate through pooled Postgres connections for transactional writes, so a service API key does not replace the database URI. The `SUPABASE_SERVICE_ROLE_KEY` and optional `SUPABASE_ANON_KEY` entries are available for future API integrations and can be blank for this app. Keep all credentials in the ignored dotenv file and off chat, the browser bundle, Git, and shell arguments.
4. Apply the versioned migrations for an empty deployment. If you are migrating an existing inventory, restore the local data into the new project before opening it for review. This creates PostGIS in `extensions` if needed. The required argument is the public project reference and does not contain a password.

   ```sh
   npm run setup
   .venv/bin/python scripts/database/migrate_database.py --project-ref YOUR_NEW_PROJECT_REF
   ```

   The migrator checks for existing footprint tables before creating the dedicated schema. The app additionally checks the deployment identity and refuses to fall back to another schema. The database URL and HTTPS hostname must identify the same project.

5. Optionally run `supabase/reviewer_role.sql` in the new project SQL editor, assign the `review_app` login a database password with your preferred secure method, and switch the API’s server-only database URI to this restricted role. On the session pooler the username includes the project reference. Keep owner credentials for migrations, administrative operations, and backups.
6. Run `.venv/bin/python scripts/scan/scan_city.py --seed-only` and `.venv/bin/python scripts/data/fetch_baseline.py --load`. The baseline is a separate comparison table. Review detections, events, scan history, and human review flags start empty.
7. Run `npm run dev` and open http://127.0.0.1:5181. Inspect `http://127.0.0.1:8011/api/health` and `/api/city-grid/progress` before piloting inference.

## Schema and access

- `a2_footprints.detection` with model/revision metadata, EPSG:4326 geometry, GiST index, review status and lineage. `detection_event` records decisions and edits. `scanned_area` records imagery results and optional cell link.
- `scan_grid_cell` records indexed clipped geometry, lease, state, attempts and timestamps. A completed scan and its footprint writes commit together. An overlapping persistence lock, cell ownership and geometric deduplication protect repeated scans.
- `baseline_footprint` holds the independently acquired Microsoft layer. Gap comparisons use indexed geometric intersection. `candidate` and `review` remain available for the earlier comparison workflow.
- `ai_building_check`, `ai_duplicate_check`, `grid_review_section`, `grid_community_review`, and `paint_later_point` separate QA and review work from the detection and scan ledgers.
- The schema is not exposed in the Data API. RLS is enabled and privileges are revoked from browser roles. The browser uses FastAPI through the same-origin dev server. The FastAPI server binds to loopback by default. Deploying a shared web endpoint would require an authenticated private web gateway.

### Basic verification

Use SQL Editor to check `SELECT PostGIS_Full_Version();` and `SELECT count(*) FROM a2_footprints.detection;`. On an empty deployment the latter returns zero. Run the three sample cells only after the separate model service passes its health check.
