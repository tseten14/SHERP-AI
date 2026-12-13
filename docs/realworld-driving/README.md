# Driving Simulation • December 13 local review

**Draft.** The map is a reconstruction. Traffic, pedestrian behavior, camera, materials, lane offsets, awnings and playback are simulator choices. The scene does not measure current street conditions.

## Try the branch

Use the existing authenticated local setup with Node 22.13+ and the repository lockfile. Use the normal root `npm run dev` and visit `/maps/realworld-simulation` on loopback. Sign in before disconnecting. The local server, same origin including port, browser storage, bundled city archive, public assets and valid session must remain available. A hosted deployment or offline authentication service is outside this test.

1. **Online** is the default. Calculate the preset route or enter longitude, latitude in both fields. Try Main/Liberty at `-83.7486026,42.2795872` and State at `-83.7406986,42.2751609`. Start, press C to cycle cameras or select Driver view, and hide the panel. Cyan chevrons follow the driving path. A mapped obstruction requires a different route. Traffic yields resume when clear.
2. **Ann Arbor Offline** in the side panel checks the archive. Prepare local streets downloads the routing data to this browser. The panel reuses verified saved streets when available. The map and static assets are already in the local checkout. Choose a new car route after disconnecting with presets, coordinates or the minimap. Local streaming generates geometry from the local server and worker. Return to Online restores the default planner.
3. **Prepare or resume city scenes** builds overlapping areas on disk. Keep the page open. Cancel retains completed areas. Use prepared scenes reloads Driving with the local index and a fixed 1 km radius. Use local streaming to leave the prepared set. Clearing site data removes saved streets and scenes and can also sign you out.

**Scope of coverage.** The archive rectangle is −83.835 to −83.645 longitude and 42.205 to 42.345 latitude. This is a snapshot extent, not the municipal polygon. There is no additional verified edge buffer. Overlap supplies a margin inside the grid. Outer windows can extend beyond the data. The local planner rejects endpoints outside the rectangle. A* on shared coordinates respects recorded direction and selected access tags, snaps to vertices within 125 m and minimizes distance. This is a simulated car route. It enforces mapped unconditional car turns where the incoming and outgoing way IDs and shared junction agree. Conditional and multi-way turn restrictions, truck constraints and live road conditions are excluded. Use Online for truck routing. The static city minimap is drawn from the loaded roads.

**Integrity and limits.** The local API checks the November 23 MBTiles SHA-256 on first use per server process. Its manifest at `/api/realworld/offline` lists archive and street checksums, counts, bytes, coverage, attribution and a rough graph memory estimate. Cache Storage receives the street data after verification. A worker stages 20 × 20 windows in IndexedDB including terrain, building and street geometry, collision shapes and traffic layout. A versioned index is committed after all areas finish. Resuming checks the hash of mesh and elevation buffers. Other structured data and shared local assets lack independent content hashes. The renderer still reads windows, builds runtime indexes, decodes some assets and uploads GPU resources. **Full Preload remains open.** The normal 22,000-feature per-window limit applies. The local USGS grid spans −83.767 to −83.721 and 42.26 to 42.294. Outside fully covered windows the offline terrain is flat. Crossing that transition can change grade.

## Matched drive review

The left image in each pair is the carried baseline and the right image is the lighting and lane revision. The clips contain 80 sampled frames per side at 5 fps, normalized to the duration of each drive. They show changes in motion. Use the trace for timing, since capture itself changes timing. The stills are approximate progress matches with the toolbar and rail cropped. Position and heading differ slightly after rounding the turn.

| Camera and settings | Motion | Four views |
| --- | --- | --- |
| Chase • Balanced clear 14:00 | [Drive](review/Cclear.webp) | [Frames](review/r2-Cclear.jpg) |
| Driver • Balanced clear 14:00 | [Drive](review/Dclear.webp) | [Frames](review/r2-Dclear.jpg) |
| Chase • Reality+ rain 21:00 | [Drive](review/Crain.webp) | [Frames](review/r2-Crain.jpg) |
| Driver • Reality+ rain 21:00 | [Drive](review/Drain.webp) | [Frames](review/r2-Drain.jpg) |

The fixed route runs east on Liberty from Main, turns south on State and passes the campus frontage. Both sides use 1280 × 800, 250 m radius, 4× car playback, no ambient population and the same pinned route input. The comparison retains street trees, landmark shapes, signs, the theater and the blue sedan. The sidewalk now extends across much of the grass between shops and curbs. A contrasting strip, awning profiles and trim give the approach to State more depth. Paint breaks at intersections. Three-lane State uses the outer lane. Wet reflections and windows remain visible. Dark shop walls and the small number of authored façades still limit recognition. Sampled footage cannot exclude single-frame popping. Actor retention at night requires a separate populated comparison.

## Measurements

[Run summaries](traces.json) include per-handoff window acquisition and build times in ms. CPU and renderer counters are first, maximum and last observations. CPU comes from HUD samples. Resource counts come from WebGLRenderer.info, not a VRAM meter. The draw hook measures JavaScript submission and program-count changes. No direct GPU timer or separate decode timer was recorded.

Use a built, running local server, the test login state created by Playwright, and run from the checkout root. Output stays outside the repo.

```sh
SHERPAI_DRIVE_RADIUS=2000 SHERPAI_DRIVE_RATE=1 node docs/realworld-driving/drive.cjs http://127.0.0.1:3000 /tmp/factory.json 2
node docs/realworld-driving/drive.cjs http://127.0.0.1:3000 /tmp/liberty.json 2
SHERPAI_DRIVE_PROFILE=Reality+ SHERPAI_DRIVE_WEATHER=rain SHERPAI_DRIVE_HOUR=21 node docs/realworld-driving/drive.cjs http://127.0.0.1:3000 /tmp/rain.json 2
SHERPAI_DRIVE_TURN=1 SHERPAI_DRIVE_RATE=4 CAM='Driver view' CAPTURE=1 node docs/realworld-driving/drive.cjs http://127.0.0.1:3000 /tmp/turn.json 1
SHERPAI_DRIVE_FAST=1 SHERPAI_DRIVE_RADIUS=500 node docs/realworld-driving/drive.cjs http://127.0.0.1:3000 /tmp/dexter.json 2
```

The driver intercepts only route calculation. Street data, worker, renderer and controls run normally. Review the original [geography evidence](../reality-plus/geography.md), [Blender assets](../realworld-blender/README.md) and [archive sources](../../apps/web/map-data/README.md). No new photographs or municipal building records were added. The [Reality View preview](https://www.youtube.com/watch?v=eNBqkc7V1nU) and [Verge article](https://www.theverge.com/transportation/1039919/tesla-fsd-v15-reality-view-gta-nhtsa-safety-rollout) informed the framing and adjacent maneuver cue. Only the preview image and article were accessible for study, not full demo playback.

## Tool selection

Repository-wide GitHub star counts and last push dates came from the GitHub repository API on December 13, 2026 UTC. Revisions identify the reviewed upstream snapshot or latest release. GitHub search also surfaced generic Three.js skills. The project already has a scene renderer, asset loaders, Blender exports and Playwright fixtures specifically for these streets. No new install, third-party skill script, MCP server or runtime dependency was needed.

| Source | Stars | Pushed in December | Revision | Decision |
| --- | ---: | ---: | --- | --- |
| [Vercel Agent Skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97) | 35,868 | 11 | 18e8440f | React guidance fits component work. No repository-wide license reported by the API. Skipped the npm skill installer, which would execute a CLI and write skill files. |
| [Anthropic Skills](https://github.com/anthropics/skills/blob/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/webapp-testing/SKILL.md) | 207,517 | 4 | c82f95bc | Terms vary by directory. Read webapp-testing guidance on waiting for rendered state. Its Python helper launches server and test subprocesses. Used the existing TypeScript tests and local frontend-design guidance instead. |
| [MCP for Blender](https://github.com/ahujasid/mcp-for-blender/tree/7bb410676253997ff174edc08a460f7e49baeeea) | 38,646 | 8 | 7bb41067 | GPL-3.0. A Python bridge and Blender add-on can run code in Blender. Kept existing authored models and generated new architectural geometry directly from footprints. |
| [meshoptimizer](https://github.com/zeux/meshoptimizer/releases/tag/v1.3) | 9,477 | 12 | v1.3 | MIT. Native build or JS/WASM encoder and decoder. Existing indexed batches suffice for the current streaming path. Evaluate spatial deduplication before changing codecs. |
| [NASA AMMOS 3D Tiles Renderer](https://github.com/NASA-AMMOS/3DTilesRendererJS/releases/tag/v0.5.4) | 2,562 | 13 | v0.5.4 | Apache-2.0. A JS tile loader would fetch and parse a separate tileset. No suitable additional licensed tileset was established. |

The existing lockfile supplied Playwright 1.65.1 for input, captures and network isolation, Three.js 0.187.0 for rendering and counters, and Next 16.4.6 for the production server. Node SQLite supplies the local data. The browser uses Web Crypto, Cache Storage and IndexedDB. Keep any future Blender authoring offline.

## Offline replay and storage

The [sample manifest](manifest.sample.json) counts rows of the archive object table. Building polygons also come from vector tiles and do not appear as a separate class in those counts. The 400 scene windows overlap. Summing their entities would double-count features. Reopen the bookmarked local URL with `?driving=offline&scenes=local` after preparation. If an area fails its mesh or elevation check, select **Use local streaming**, then **Verify and repair city scenes**. With no active index use **Prepare or resume city scenes**.

The persistent Chromium test profile took about 153 seconds to prepare 400 windows. IndexedDB reported 3,075,337,872 bytes, plus 3,257,088 bytes for Cache Storage. Typed geometry and elevation arrays summed to about 8,260 MB before disk compression. No window reached the feature cap. A private browser context stopped around halfway. Use a persistent profile with spare disk capacity. The test profile is separate from any personal browser.

To repeat the disconnected check, allow only the authenticated local origin. Block the live map route endpoint, transit, terrain tiles and the world endpoint before reopening the prepared URL. Start a new car route using the coordinates above. Repeat after restarting the headless browser with the same storage directory, from `-83.7999968,42.2913658` to `-83.819474,42.295627`. Expect arrival, an area change, and zero attempts at these endpoints. Use `-83.64,42.26` as the destination to check boundary rejection. Restore the world endpoint before testing local streaming or Online. Request blocking was at the browser layer. It does not simulate local-server shutdown, a revoked login, or an OS network firewall.

**Next residency experiment.** Compare unique spatial batches with the overlapping 8.26 GB set before attempting all-city allocation on this 24 GiB machine. Index static meshes by source and cell, retain terrain seams, and instrument texture decode, WebGL buffer and texture uploads, draw passes and memory through a cold restart and a west-to-campus drive. The present per-window scene swap still depends on those operations. Keep the mode described as disk streaming until all are proven absent during driving.

Latest interface checks include [Online](review/online.png), [prepared scenes](review/prepared.png) and [390 px planner](review/phone.png). The phone panel is closed at startup. Use **Hide panel** to return to the unobstructed driving view. The desktop captures show the same starting street after fixing prepared-scene placement. Population and asset loading times differ.
