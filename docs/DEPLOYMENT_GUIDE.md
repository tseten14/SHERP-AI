# Run Data Ingestion Pipeline and MapDiff AI with SherpAI

Use the SherpAI Next.js workspace and PostgreSQL database. GeoData runs its ingest transforms in PySpark and requires JDK 17 or 21. Both Python services use local loopback for this setup. Open Workspaces at `http://127.0.0.1:3000` and look under **Mapping** for **Data Ingestion Pipeline** and **MapDiff AI**.

## Use the integrated local launcher

Complete the [host setup](DEVELOPER_GUIDE.md#first-run) and install the [local PostGIS prerequisites](../data-pipeline/README.md) first. Stop the website-only launcher before using the same port. Install the mapping dependencies once and initialize local PostGIS. The web lab includes both trained networks. The comparison service loads the bundled fine-tuned checkpoint on startup or first use.

```sh
npm run db:start
python3 -m venv products/geodata-engine/.venv
products/geodata-engine/.venv/bin/python -m pip install \
  -r products/geodata-engine/backend/requirements.txt \
  -r products/mapdiff-ai/requirements.txt
npm run dev
```

The integrated launcher initializes the GeoData schema in the local map database, starts both Python services on loopback, and routes them through the same SherpAI address. The launcher uses the combined environment above, or the absolute interpreter path set in `SHERPAI_MAPPING_PYTHON`. It locates Homebrew JDK 17 on macOS, with `JAVA_HOME` available for other installations. Real Estate is available in the same menu and can read city records directly. See the [Real Estate guide](real-estate/README_REAL_ESTATE.md) for its optional data and enquiry settings.

The steps below cover separate service configuration for another database or deployment.

## 1. Prepare the database and GeoData

From the repository root, install Node dependencies and follow [GeoData setup](GEODATA_ENGINE.md#run-locally) to start PostGIS, create the `geodata` schema and configure the restricted runtime login. Point `JAVA_HOME` to an installed JDK when `java` is outside the current `PATH`, then run GeoData on `127.0.0.1:8767`. On this Mac the Homebrew JDK is available via `brew --prefix openjdk@17`. Start one GeoData process per local Spark driver. The standard SherpAI map inventory can continue to use the bundled archive or its existing map database role.

## 2. Set the application environment

Configure `SHERPAI_GATE_USER`, `SHERPAI_GATE_PASSWORD` and `SHERPAI_GATE_SECRET` in an ignored `apps/web/.env.local` or the web server environment. Add these server-side values and use the same mapping token in GeoData and MapDiff.

```dotenv
SHERPAI_GEODATA_URL=http://127.0.0.1:8767
SHERPAI_MAPDIFF_URL=http://127.0.0.1:8768
SHERPAI_MAPPING_TOKEN=<same_random_token_in_all_three_processes>
```

`SHERPAI_MAPPING_OPERATORS` is a comma-separated list of existing authorized usernames. The configured gate user can operate mapping tools. A signed-in user can inspect data. Operator access is required to submit ingestion, run prediction, review proposals and restore a historical version. This release assumes everyone with a SherpAI session may read all mapping data in that deployment.

Set `SHERPAI_SIGNUP_MODE=closed` for restricted workspaces before loading private datasets. Existing accounts can still sign in. Create accounts before granting them mapping operator access. Registration cannot claim an identity already reserved for an operator. Set `SHERPAI_PUBLIC_ORIGIN` to the managed HTTPS origin for sign-in and request-origin validation. Configure the reverse proxy to overwrite forwarded scheme headers and enforce the expected host.

Account sessions and request limits share one store. For a single host, set `SHERPAI_ACCOUNTS_DB` to a private, durable SQLite file. On Vercel, set `SHERPAI_ACCOUNTS_DATABASE_URL` to a pooled Postgres connection with a dedicated role. Create the private `sherpai_auth` schema and grant the role USAGE and CREATE there. The app creates its tables at startup. Keep the schema outside the provider's public API and set `SHERPAI_ACCOUNTS_TLS_CA` to the provider's CA if needed for certificate verification. Keep the connection and `SHERPAI_GATE_SECRET` server-side and redeploy after changing production variables. A new account store starts empty.

For **Ask SherpAI**, set `OPENAI_API_KEY` as a server secret in the web environment and restart or redeploy. Keep it out of public variables. The signed-in chat route uses GPT-5.4 mini through the OpenAI Responses API with response storage disabled. The account store enforces eight requests per account and 40 across the installation per minute. Requests can incur API charges. Without a key, the site still runs and chat points to the user guide.

Set companion URLs before building the website so its frame policy includes the correct origins. On Vercel or with a non-loopback `SHERPAI_PUBLIC_ORIGIN`, companions require HTTPS and cannot fall back to a local server. The emissions explorer has a published default. Other unconfigured tools show an unavailable message. Leave `SHERPAI_DEV_ORIGIN` to the integrated local launcher.

## 3. Prepare and start MapDiff

Use the [bundled release](../products/mapdiff-ai/release/README.md) for noncommercial TbV research or [train a local model](ML_TRAINING_GUIDE.md#download-and-train). The command uses the combined Python environment from the integrated setup. If you installed MapDiff separately, use that environment’s interpreter. Run from the repository root with the same `SHERPAI_MAPPING_TOKEN` as GeoData.

```sh
export SHERPAI_GEODATA_URL=http://127.0.0.1:8767
PYTHONPATH=packages/mapping-contracts/python:products/mapdiff-ai \
  products/geodata-engine/.venv/bin/python -m uvicorn mapdiff_ai.api:app \
  --host 127.0.0.1 --port 8768
```

The default model directory is `products/mapdiff-ai/release`. Override the service with `SHERPAI_MAPDIFF_ARTIFACT_DIR` pointing to an absolute experiment directory. The lab always uses the files from the web build. The persistent SQLite prediction queue defaults to that product's `artifacts/jobs.sqlite3`. Set `SHERPAI_MAPDIFF_JOB_DB` to a writable persistent file if the artifacts directory is read-only. Use one MapDiff worker process for the local queue.

## 4. Start the workspace and exercise the integration

```sh
npm ci
npm run dev
```

For a production-mode local check, run `npm run build` and `npm run start --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3000`. The two private services must be running for the mapping tools. The existing companion tools continue to use their usual launch commands.

1. Import the historical GeoData samples. Use **Input** to view the source on the map, **Processing** to inspect validation, and **Results** to review the published version and download the processed GeoJSON. Open **Advanced options** when the source has a specific license, CRS, or declared coverage. [Historical GeoData samples](GEODATA_ENGINE.md#ingest-both-historical-samples)
2. Generate [an annotated crosswalk example](ML_TRAINING_GUIDE.md#inspect-and-replay-an-annotated-crosswalk) and import its map and observation JSON requests into GeoData using the documented API. Those request files wrap their source geometries with coverage and provenance.
3. Open MapDiff AI → **Compare maps**, select the corresponding map and observation, and run a comparison. Toggle Original map, Observation, Detected changes and Combined. Select a proposal to inspect the evidence.
4. Accept or reject the proposal. Acceptance returns a new map version. Open the published version in Driving Simulation to view the overlay. If a simulator scene is open at another location, click **Center on overlay**.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Mapping service unconfigured or unavailable | Verify the private service URLs, shared token and loopback processes. GeoData `/health` also checks the PostGIS schema. |
| Signed in but write returns 403 | Use the configured gate user or an operator username and keep the request on the same origin. |
| Spark startup or processing is unavailable | Check `JAVA_HOME`, Python environment, worker and driver process permissions, and GeoData logs. Restart GeoData after fixing the runtime. |
| Invalid source CRS or extent | Check axis order and declared input CRS, and ensure the coverage contains normalized features. GeoData returns ingestion quality details. |
| Model unavailable | Check that `checkpoint.json` (or legacy `checkpoint.pt`) and `metrics.json` come from the same training run. The service checks their hash and version. |
| Removal proposal missing | Verify the observation's coverage and measured registration error and declare the feature type complete only when the source meets both conditions. |
| Publishing returns 409 | Reload the current version and run a new comparison. The proposal preserves its original map version. |
| Approved map missing on the minimap | Use the published version's **Open in Driving Simulation** link and center on the overlay if the current scene is elsewhere. |

## Managed deployment verification

Provision a separate database runtime login, keep both Python services private to the gateway, and use HTTPS for non-loopback upstream URLs. Apply the database migration and install the licensed checkpoint before enabling the gateway. Provide a durable account store before opening registration. Confirm the deployment has the managed origin, both service URLs and the corresponding mapping token in server-side settings.

Verify login and session persistence across requests before exercising the signed-in GeoData and MapDiff health endpoints. In staging, run a known ingest-to-review workflow with a disposable dataset. Match the deployed commit to the release SHA and record the health and workflow results separately from the frontend build status.

### Run the readiness check

Run the configuration check in the web process environment, or inject the same settings through the deployment's approved secret store.

```sh
node scripts/check-deployment.mjs
```

The default command checks the managed HTTPS origin, account secret and configured account store location separately from both private mapping service URLs and the shared service token. It reports variable names and validation results. It sends no network requests. A present setting confirms its shape or presence. Verify storage durability, account provisioning, proxy settings and database grants in the deployment environment.

Run the live check from an authorized network. Set `SHERPAI_CHECK_ORIGIN` to the trusted deployment's exact HTTPS origin. Supply the value of an existing `sherpai_gate` cookie from that origin as `SHERPAI_CHECK_SESSION` through your approved secret mechanism. Keep the session value out of command arguments, shell history and logs. Unset it when finished.

```sh
node scripts/check-deployment.mjs --live
```

The live check reports the sign-in page, GeoData and MapDiff independently. Without a session secret the account pages display an availability notice and preserve the requested return path. The check reports `accounts_unavailable` for this state, even when HTTP returns 200. A reachable form alone cannot confirm a working login. With no session supplied it reports the sign-in page and marks mapping checks as skipped. With a session, it first checks that each health endpoint denies anonymous access, then sends the cookie to those paths on the same origin. It uses GET requests, stops on redirects and reports status codes and known failure categories without echoing response bodies. The private service token stays behind the gateway.

GeoData readiness verifies the PostGIS schema and PySpark version reported by the health endpoint. MapDiff readiness verifies the configured model artifact reported by its health endpoint. Run the staged import and comparison workflow separately to verify cross-service permissions, durable state and job execution. Verify the deployed commit using your hosting platform's release record.

Both modes exit 0 when all requested readiness checks pass, 1 when a check fails or is skipped, and 2 for invalid command usage. To test the CLI against local fixtures, run `node --test scripts/check-deployment.test.mjs`.
