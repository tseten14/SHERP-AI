# SherpAI GeoData Engine and MapDiff AI architecture

The existing SherpAI Next.js application hosts the two workspaces. Core product logic lives in separate Python services. GeoData uses PySpark for ingestion processing and stores versioned spatial records in the existing PostgreSQL/PostGIS database. Existing map rendering, traffic, CV, routing and companion services keep their current entry points.

## Repository baseline

The base revision is `5f52c24c538efb3089442b5c87d13c50e4889f2c` on `main`. The original worktree contained edits to the mobility asset baker and player model. The initiative uses separate worktrees so those edits stay out of the release. See [the testing report](../TESTING_REPORT.md) for baseline commands and results.

| Existing component | Integration decision |
| --- | --- |
| Next.js workspace, signed session gate, MapLibre and Three.js | Add two native tool routes and session-aware server endpoints. Keep the runtime map stack. |
| Standalone CV Scan and Satellite, ThermalPredict AI, Traffic/GeoAI, A2 | Keep companion launch and request paths. Their checkpoints and credentials belong to their services. |
| `data-pipeline` PostGIS and bundled Ann Arbor MBTiles | Add a `geodata` schema. The archive remains readable as a historical sample. Existing inventory and tile schemas retain their own revision mechanism. |
| RealWorld Simulation map loader and routing engine | Offer a version overlay in the map view. Evaluated crosswalk and lane-boundary proposals are research layers. Traffic and routing authority stays with the existing simulation data. |
| GitHub Actions web build, type check, lint and headless browser tests | Add product and integration checks. Dataset acquisition and training are explicit, reproducible operator steps. |

## Data and request flow

```mermaid
flowchart LR
    U[Signed-in SherpAI workspace] --> N[Next.js mapping API]
    N --> G[GeoData Engine]
    N --> M[MapDiff AI]
    D[GeoJSON or spatial CSV] --> G
    G -->|Normalize and consolidate features| E[Local PySpark workers]
    E -->|Bounded validated batch| G
    M -->|Read snapshot and observation| G
    M -->|Stage version-bound proposals| G
    G --> P[(PostGIS geodata schema)]
    U -->|Operator review| N
    G -->|Accepted proposal publishes immutable version| P
    N -->|Read-only version overlay| S[RealWorld Simulation]
```

GeoData parses bounded source inputs, uses PySpark partitions to validate and normalize geometry, groups duplicate IDs before publishing, records provenance and quality, and writes immutable versions to PostGIS. MapDiff uses a task-trained PyTorch classifier on registered vector pairs. Original and observed inputs remain available for human review. The prediction path passes proposal IDs and evidence to GeoData; only an authorized review can advance the map head. Review checks the original version in the same transaction, so concurrent reviews cannot silently overwrite each other. A stale proposal can be inspected or rejected. Recompute against the current head before accepting further changes.

The first model addresses crosswalks and lane boundaries with aligned vector observations. Sensor decoding, surveying, large background workloads and canonical simulation-network edits are outside this release slice. An observation must explicitly establish coverage and quality before absence is treated as a possible removal. See [shared contracts](../SHARED_CONTRACTS.md) and [model evaluation](../MODEL_EVALUATION.md).

## Ownership

| Role | Primary files |
| --- | --- |
| Lead | `packages/mapping-contracts/`, Next gateway, both workspace routes, simulation overlay, integration and release |
| GeoData specialist | `products/geodata-engine/` and the GeoData guide |
| MapDiff specialist | `products/mapdiff-ai/`, training guide and evaluation |
| Independent QA | Baseline, regression and bug reports, verification cases and scoped repairs |

The three specialists run GPT-6.2 Sol with high reasoning. The active lead session model is controlled by Codex.
