# Autonomy-Roadmate

<img src="public/favicon.svg" width="64" height="64" alt="Autonomy-Roadmate mark" />

An interactive workspace for autonomous-vehicle route assessment. Compare road-following routes, explore roadway data quality, and see how routing priorities and simulated conditions change a recommendation.

## Features

- Compare candidates using balanced, conservative, data-rich, or low-complexity profiles, or tune your own weights.
- Explore route geometry, confidence, freshness, and illustrative hazards on the map.
- Compare scoring strategies and test scenario closures, confidence thresholds, and freshness penalties.
- Save route snapshots, routing profiles, and private road reports to your account.
- Export data gaps as CSV or GeoJSON and print an assessment report.

## Data and methodology

Road geometry, distance, and travel-time estimates come from OpenStreetMap routing through OSRM. Place search uses OpenStreetMap geocoding. Quality metrics and hazards are deterministic sample data; scenario changes are simulations. Route assessments support comparison and do not guarantee safety.

The app's `/methodology` page explains the scoring pipeline, source labels, privacy boundaries, and limitations.

## Stack

React, TypeScript, TanStack Start and Router, Vite, Tailwind CSS, Leaflet, and Supabase.

## Run inside SherpAI

The product is mounted at `/local-tools/autonomy-roadmate/` inside the persistent `/tools/autonomy-roadmate` workspace. Begin at the SherpAI repository root.

```sh
cd products/autonomy-roadmate
npx bun install --frozen-lockfile
cd ../..
npm run dev
```

The source comes from [Autonomy-Roadmate](https://github.com/tseten14/autonomy-roadmate) at `90ed2ff`. The application keeps its own TanStack router, scoring engine, Leaflet map, server functions and account schema. The embedded view uses the central SherpAI tokens. Sending an Explore center pans the map and preserves both trip endpoints.

## Standalone and production

From the SherpAI root, `npm run dev:companions -- roadmate` starts just this product on port 8185.

Run these commands in this product directory with Node 22.12 or newer.

```sh
npm run dev -- --host 127.0.0.1 --port 8185
npm test
npx tsc --noEmit
ROADMATE_BASE_PATH=/local-tools/autonomy-roadmate/ npm run build
NITRO_HOST=127.0.0.1 NITRO_PORT=8185 node .output/server/index.mjs
```

Omit `ROADMATE_BASE_PATH` for a root-mounted standalone build. The default production preset is a Node server. Forward the entire configured base, including queries, assets and POST bodies, to that service. Statically serving its HTML does not provide the routing, geocoding or private workspace server functions. An external iframe deployment may supply `VITE_SHERPAI_PARENT_ORIGIN` as an exact origin.

## Accounts

Route assessment, lab comparisons, scenarios, exports and methodology run without Supabase credentials. To enable accounts, copy `.env.example` to the ignored `.env.local`, then supply the public project URL and publishable (or legacy anonymous) key for Vite and the server. Build again after changing client settings. Configure the same Supabase project and its owner-scoped policies for saved assessments, profiles and road reports. Database migrations are separate maintainer operations.

For Google sign-in and email confirmation, allow the actual application callback in Supabase Auth redirect settings. For the standard SherpAI mount this is `https://<host>/local-tools/autonomy-roadmate/?return=workspace`. Password recovery uses `https://<host>/local-tools/autonomy-roadmate/reset-password`. The standalone callbacks are its own origin's `/` and `/reset-password`. Google authorization initiated from an iframe runs at the top level.

Route explanations summarize the computed scores, supplied reasons, trade-offs and robustness trials deterministically. The routing and geocoding providers require network access.
