# Street assets in Driving Simulation

SherpAI reads reviewed, self-contained GLBs from `apps/web/public/realworld/tripo/`. The catalog includes a hydrant, post-top street lamp, cedar bench, and bus stop marker modeled in Higgsfield's hosted 3D Jutsu workspace. Each entry records its source project. The cedar grain and generic transit pictogram are baked into the exported GLBs. The positions come from the mapped street inventory, with numeric bearings used for benches and bus stop markers when supplied. Their appearance is illustrative. Driving, builds, and the importer make zero generation requests and spend zero provider credits.

Download a GLB from a Higgsfield project and import it locally. Use the stable project page as provenance and keep the temporary download URL out of the catalog.

```sh
TRIPO_ASSET_TOOLS=/tmp/sherpai-tripo-tools node apps/web/scripts/tripo-assets.mjs \
  import fire_hydrant ./exports/hydrant.glb --provider higgsfield \
  --source 'https://higgsfield.ai/3d-jutsu/PROJECT_ID'
```

The player sedan uses a tuned version of the existing CC0 Family Sedan source, with the original wheel pivots retained. The ambient fleet still uses its existing near and distant models. Set `NEXT_PUBLIC_REALWORLD_GENERATED_ASSETS=0` before building to return to the original street objects and player sedan for comparison.

## Higgsfield finishes on the Blender scene

The Blender bench uses the cedar albedo from the existing Higgsfield bench project. An offline build adds wood-grain UVs to the slat primitive and embeds the image. Its positions, normals, triangle indices and two-primitive budget match the original Blender bench. If the hybrid file fails to load, the renderer tries the Blender bench and then shows the procedural bench at the same mapped position. [Higgsfield cedar bench project](https://higgsfield.ai/3d-jutsu/54694ec1-4baa-401e-82aa-e2b4c23eb072)

Thompson Street masonry uses two 256 × 256 lossless WebP maps derived from the Higgsfield brick and limestone albedos. Red and green store tangent-space normal components, and blue stores estimated material roughness. The masonry shader samples one packed map near the camera, fades the finish from 12 to 55 metres, and skips the texture sample in the distance. The existing albedos remain visible if the packed files are unavailable. The relief is illustrative and leaves the mapped building envelope, windows and collisions in the existing scene. [Higgsfield masonry project](https://higgsfield.ai/3d-jutsu/e0975d2e-b241-4f14-9a1f-ed2cacc1e8e2)

To regenerate the package, export both projects as GLBs, then run the offline builder with the same `TRIPO_ASSET_TOOLS` environment used by the importer. Review the resulting hashes and publish only the files referenced by the manifest. Generation and export processing are outside the simulator. The running application serves the resulting files from its own origin.

```sh
TRIPO_ASSET_TOOLS=/tmp/sherpai-tripo-tools node apps/web/scripts/higgsfield-street-finishes.mjs \
  /path/to/thompson-masonry.glb /path/to/higgsfield-bench.glb /tmp/higgsfield-review
```

On the M5 Pro, matched South State Street playback in Balanced averaged 60.0 FPS with the Higgsfield files enabled or blocked. The 95th-percentile frame intervals were 17.7 ms with the files enabled and 17.8 ms with them blocked. Both samples recorded 205 median draws. The short clear-day trace used local data and disabled simulated traffic.

## Studio free-credit workflow

The plan command lists the reviewed slots and their prompts. Confirm the credit price and export availability shown on your account before each generation. The Developer API has separate billing. [Studio pricing and credits](https://www.tripo3d.ai/product-doc/getting-started/pricing-credits) · [Developer API pricing](https://developers.tripo3d.ai/en/pricing)

Use original, generic prompts and record the public source link for each exported model. Review the actual asset and any third-party rights before adding it to the repository. Tripo's November 2026 terms describe Free Outputs as public by default and cover their reuse in §5.2.1. Review the terms for the export you use. [Tripo terms](https://www.tripo3d.ai/terms)

```sh
node apps/web/scripts/tripo-assets.mjs plan
npm install --prefix /tmp/sherpai-tripo-tools @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1 meshoptimizer@1.3.0 sharp@0.35.6
TRIPO_ASSET_TOOLS=/tmp/sherpai-tripo-tools node apps/web/scripts/tripo-assets.mjs \
  import street_lamp ./exports/lamp.glb --source https://www.tripo3d.ai/<public-model-path>
```

Replace the source placeholder with the exported model's public page. The same command accepts each slot below. For a building, provide the exact mapped feature ID with `--feature` and check its footprint fit from multiple angles.

## Slots and visual review

| Slot | What to review | Triangle / primitive / file ceilings |
| --- | --- | --- |
| `sedan` | Chassis and four direct wheel nodes named `wheel_FL`, `wheel_FR`, `wheel_RL`, and `wheel_RR` with hubs at their pivots. Forward is +Z and up is +Y. Check steering, suspension mount, brakes, and wheel rotation after import. | 6,000 / 10 / 1,000,000 B |
| `pedestrian` | Skin the exported model offline and retarget in-place `idle` and `walk` clips. Forward is +Z. The runtime fits height to 1.73 m and controls gait from walked distance. | 3,500 / 3 / 650,000 B |
| `building` | Choose one simple, nearly axis-aligned rectangular footprint. The scene fits the model to the mapped envelope and height. Courtyards, rotated rectangles, measured landmarks, and other buildings use their existing geometry. | 4,500 / 3 / 750,000 B |
| `stop` | Check the octagon, STOP lettering, and face orientation. A mapped numeric bearing is used when available. | 180 / 2 / 100,000 B |
| `street_lamp` | Check the pole base, clear silhouette, and arm orientation. The light fixture is illustrative. | 420 / 2 / 145,000 B |
| `fire_hydrant` | Check the base and silhouette. The model is fitted to the slot's metre dimensions. | 320 / 2 / 100,000 B |
| `bench` | Check wood grain, terrain contact, and the front of the bench. | 800 / 2 / 65,000 B |
| `bus_stop` | Check the two-sided pictogram, terrain contact, and the transit layer toggle. | 180 / 2 / 35,000 B |

Tripo's raw character and vehicle meshes require rig preparation in a local editor before import. The existing vehicle rigs and walking animation are the fallback. The sheet in `recipes.json` sets maximum counts, dimensions, and prompts. Reject geometry that intersects the road or diverges materially from its reviewed footprint. Use manually retained lettering or a texture atlas for a sign when the generated lettering is wrong.

## Rendering and caching

- The importer checks for embedded geometry and images, deduplicates data, joins compatible static primitives, reduces geometry when needed, and resizes textures to at most 512 px for buildings and actors or 256 px for roadside props. It rejects files outside the slot budget. The resulting filename includes the content hash. The manifest retains the source link, full hash, and measured counts. Keep raw exports outside the public directory.
- The browser reuses each imported GLB by content-addressed URL. The static renderer shares materials and geometry within the scene, instancing props in 48 m cells and creating at most one new batch per update. Farther cells use their existing schematic models. The Performance and automatic relief paths cap generated static detail at 9,000 triangles and five primitives per frame candidate set. Other profiles cap it at 24,000 triangles and twelve primitives. Existing actor budgets control the near-to-distant transition.
- Existing footprints, terrain, vehicle profiles, collision, routing, actor policy, and replay supply all simulation inputs. A missing or unloadable GLB leaves the local authored model or procedural mesh visible. Unloading a window disposes its instance buffers. GPU assets are released when the simulator closes.
- Use **Data & performance** to see how many imported static instances are active. Recheck Munger-to-Hadley in Performance and a higher profile with your final models. Use an identical camera, viewport, and route for frame-time and draw-call comparisons.

Publish the optimized asset and its catalog entry together, then rebuild. Remove the relevant catalog entry and rebuild to restore the original model everywhere.
