# Web preparation scripts

Start in the repository root. Use `node apps/web/scripts/prepare-map.mjs` after a fresh install when running Next.js alone. The integrated development launcher and production build already run it.

| Output | Source |
| --- | --- |
| Local MapLibre worker, expanded city archive and campus overlay | [prepare-map.mjs](prepare-map.mjs) and [prepare-explore.mjs](prepare-explore.mjs) |
| World Simulation browser dependencies and licenses | [prepare-world.mjs](prepare-world.mjs) |
| Homepage inventory image and account animation paths | [render-atlas.py](render-atlas.py) and [export-account-map.py](export-account-map.py) |
| City inventory, source imports and deduplication | [ingest-city.py](ingest-city.py), [flood zones](fetch-flood-zones.py), [places](fetch-overture-places.py), [Mapillary](mapillary_features.py) and [ingestion test](test-ingestion.py) |
| Compatibility data for older street scenes | [legacy-crossings.mjs](legacy-crossings.mjs). Use `--check` to compare the table with the current archive. |
| Vehicle, tree and street assets | [Mobility](bake-mobility.mjs), [tree atlas](bake-tree-atlas.mjs), [Blender](../../../docs/realworld-blender/README.md) and [asset imports](../../../docs/architecture/TRIPO_ASSETS.md) |
| Visual review | [capture-matrix.mjs](capture-matrix.mjs) |

The files under `public/gaming-simulation/` belong to World Simulation at `/maps/gaming-simulation`. This preparation step does not install the [Mac game](../../../products/simulation/gaming-simulation/README.md). The [homepage film](../../../marketing/physical-world/RENDER.md) also has a separate production process. Its player reads the MP4, WebP poster and WebVTT captions from [public/film](../public/film/).

Check the source license and input revision before regenerating imagery or models. The [data pipeline](../../../data-pipeline/README.md) manages database releases and offline evidence. Local runtime output under `public/map-runtime/` is regenerated from source.
