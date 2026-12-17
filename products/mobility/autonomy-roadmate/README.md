# Autonomy-Roadmate

<img src="public/favicon.svg" width="64" height="64" alt="Autonomy-Roadmate mark" />

Test how often a route recommendation changes when priorities or road conditions vary. Compare two routes on a map, inspect the trade-offs and export the simulated choices for analysis.

## Features

- Compare candidates using balanced, conservative, data-rich, or low-complexity profiles, or tune your own weights.
- Explore route geometry, confidence, freshness, and illustrative hazards on the map.
- Compare scoring strategies and test scenario closures, confidence thresholds, and freshness penalties.
- Save route snapshots, routing profiles, and private road reports to your account.
- Export data gaps as CSV or GeoJSON and print an assessment report.

## Run a route choice experiment

1. Choose **Try the Ann Arbor experiment** or assess a trip with at least two eligible candidates and select **Experiment with these routes**.
2. Choose two routes and profiles in **Lab**. Start with Balanced and Conservative on A and F. With seed 426, 500 trials and ±30% variation, Balanced picks A 488 times and Conservative picks F 500 times. These are simulated pairwise decisions.
3. In **Evidence**, inspect the signed score gap, its bootstrap interval and the direction of switches. **Drivers** shows contributions and sensitivity to individual priorities. **All routes** shows how often each route wins outright and its mean loss in points relative to the best available score.
4. Change a single factor in **Scenario**, then return to Lab. Export **Trials CSV** for per-trial weights (as multipliers), scores and gaps in points. **Report JSON** includes the settings, normalized feature scores, statistics and trial rows in 0–1 score units. Neither export includes coordinates, place names or private reports.

The default Monte Carlo experiment independently multiplies each weight by a uniform draw between 0.7 and 1.3, then normalizes. Both profiles receive the same draws. A fixed route pair keeps the first-minus-second gap interpretable when the ranking changes. The mean gap interval uses 1,000 percentile bootstrap resamples. The regression uses centered multipliers because normalized weights sum to one.

For the first route’s win share, a [Wilson interval](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm) and an exact two-sided [sign test](https://www.itl.nist.gov/div898/software/dataplot/refman1/auxillar/signtest.htm) exclude ties. The [exact McNemar test](https://www.statsmodels.org/stable/generated/statsmodels.stats.contingency_tables.mcnemar.html) compares opposite switches on the same draws, excluding ties under either profile. Scores within 1e-12 are treated as tied. The intervals measure Monte Carlo error conditional on the model. Exploring multiple pairs is descriptive and cannot establish actual driving behavior.

## Data and methodology

New trips use OSRM and OpenStreetMap geocoding. The bundled [Ann Arbor snapshot](src/lib/ann-arbor-routes.json) contains six OSRM routes from Kerrytown to Michigan Stadium, captured December 13, 2026. Geometry is stored in latitude/longitude order with distance in metres and duration in seconds. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. Replaying the example requires no routing request. Background map tiles and new trips require a connection. Quality metrics and hazards are deterministic sample data. Route assessments cannot guarantee safety.

The app's `/methodology` page explains the scoring pipeline, source labels, privacy boundaries, and limitations.

## Where to edit

- [Ann Arbor replay](src/lib/ann-arbor.ts) reconstructs the example from saved geometry. [Candidate scoring](src/lib/av.ts) generates repeatable sample features from the trip and route IDs.
- [Experiment statistics](src/lib/experimentation-statistics.ts) uses a separate seed for trial weights. Run `npm test -- src/test/experimentation-statistics.test.ts` to check the paired comparisons.
- [Server functions](src/lib/platform.functions.ts) handle provider calls. Keep private road reports separate from the simulated features.

## Stack

React, TypeScript, TanStack Start and Router, Vite, Tailwind CSS, Leaflet, and Supabase.

## Run inside SherpAI

The product is mounted at `/local-tools/autonomy-roadmate/` inside the persistent `/tools/autonomy-roadmate` workspace. Begin at the SherpAI repository root.

```sh
cd products/mobility/autonomy-roadmate
npx bun install --frozen-lockfile
cd ../..
npm run dev
```

Source of truth for this tool is `products/mobility/autonomy-roadmate/` in the SherpAI repository. The application keeps its own TanStack router, scoring engine, Leaflet map, server functions and account schema. The embedded view uses the central SherpAI tokens. Sending an Explore center pans the map and preserves both trip endpoints.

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
