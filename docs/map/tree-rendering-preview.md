# Tree rendering preview

The existing map showed individual greenery dots at intermediate zooms and a basic faceted tree at close range. The preview uses numbered canopy clusters at zooms 13–14, a tree-shaped sprite at zoom 17, and instanced trunk and crown geometry from zoom 18. Count layers are currently generated only up to zoom 14, so the tree overlay is quiet at zooms 15–16. Recognizable broadleaf and conifer silhouettes use the recorded species when available. Inventory dimensions inform model sizing. Unspecified dimensions use a display default. The existing object IDs and stored attributes are used throughout.

[Earlier Explore dot view](screenshots/explore.png) · [Maynard close-up before](screenshots/trees/before.png) · [Maynard close-up after](screenshots/trees/after.png)

## Maynard Street repeat

Playwright ran the production builds with Chrome 158.0.8127.37 on an Apple silicon Mac. For each run, it selected New York Pizza Depot, entered Game Mode parked on Maynard, enabled scanning, then held forward during eight seconds of browser animation-frame timings. The viewport was 1440 × 900 CSS pixels. Captures use device scale 1. Measurements at each scale use one run per revision.

| Device scale | Revision | Median | p95 | p99 | Stalls over 100 ms |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | Before | 16.7 ms | 16.8 ms | 16.8 ms | 0 |
| 1 | Preview | 16.7 ms | 16.7 ms | 16.8 ms | 0 |
| 2 | Before | 16.7 ms | 16.7 ms | 16.8 ms | 0 |
| 2 | Preview | 16.7 ms | 16.7 ms | 16.8 ms | 0 |

The run passed the provisional 20 ms p95 and 33 ms p99 targets. Animation-frame timing measures browser cadence. GPU timing, steering latency, Safari, mobile hardware, and simultaneous performance across modes still need dedicated tests. The preview uses three shared instanced batches for trunks, broadleaf crowns, and conifer crowns. It caps nearby tree instances at 140. Full distance-based sprite fallback and 3D feature picking remain outside this preview.

To repeat from the repository root, start the relevant revision's production build on a local port, then run `node apps/web/scripts/benchmark-trees.mjs before 3041` or `node apps/web/scripts/benchmark-trees.mjs after 3042`.
