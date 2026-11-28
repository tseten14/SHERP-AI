# Navigate phase 1

## Building diagnosis

The basemap excluded buildings inside the local inventory's rectangular extent. The local style only draws extrusions at zoom 15 and above. In addition, the packaged local tiles do not provide building features at every source zoom, and the original importer does not include every OSM building relation. That leaves gaps whenever the pitched camera needs building coverage the local source does not supply. The two layers could also overlap at the edge because the basemap filter tests whole geometry containment. Both layers originally used translucent extrusion paint.

During Navigate playback, OpenFreeMap supplies the building layer across the full viewport. The app hides local extrusions for that mode and renders the remaining layer opaque. Other modes retain their existing sources. MapLibre keeps a larger cache and can finish tile requests during zoom changes. Cache retention helps for already loaded tiles. Uncached coverage still depends on provider availability.

The South Main test did not reproduce a sharp count drop on the baseline. The coverage diagnosis comes from the layer configuration and importer. The benchmark checks for a drop of more than 45% when the preceding frame has more than 20 rendered building features. It does not detect every per-building artifact.

## Camera and pavement cues

The Chase defaults are 66° pitch, zoom 19, and a top padding of 33% of the canvas height to frame more of the road ahead. Anticipation starts at 150 m. It eases toward 54° pitch, zoom 18.32, and 43% top padding by 35 m before the turn. The approach can borrow up to 16% of the angular difference to Valhalla's exit bearing. Bearing and framing damp over 290 and 360 ms respectively. The per-update bearing step is capped at 3.5° during playback. Seeking and deliberate camera changes can reposition directly.

The direction comes from Valhalla's maneuver instruction. The pavement arrow uses the route points and the maneuver's `begin_shape_index`. The exit label comes from `street_names` and stays on the map briefly after the turn. The route line starts a short distance ahead of the car during playback. Missing street names or insufficient exit geometry leave the route line and compact turn cue. The current response supplies no lane guidance for this drive, so lane arrows are omitted.

## Reproduce the drive

Run the production build locally, then run `node apps/web/scripts/benchmark-navigate.mjs after 3044 1` from the repository root. Repeat with `4` and `slow`. The script confirms that Valhalla returned a left turn onto Hill Street and starts the sampling window about 166 m from that turn. It hides the panel and records rendered arrow and label features, the projected car position, building count drops, frame times and camera bearing changes. The slow case adds 450 ms to matching vector tile requests. For a before run, use commit `3f9d6ec`, which adds the harness without rendering changes.

## Local Chrome results

Production builds at 1440 × 900 on the same Mac. One run per revision and condition.

| Condition | p95 before → after | Cue first sampled after | Peak bearing step before → after | Car in viewport after | Sharp building drops before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1× | 16.8 → 16.7 ms | 165 m | 0.94° → 0.79° | 1791 / 1791 | 0 → 0 |
| 4× | 16.8 → 16.8 ms | 157 m | 2.03° → 1.83° | 447 / 447 | 0 → 0 |
| 1×, delayed tiles | 16.8 → 16.8 ms | 166 m | 0.94° → 0.79° | 1788 / 1788 | 0 → 0 |

All three revised runs met the 100 m cue target and the 4° per-frame acceptance limit. The correct street label appeared after the turn in each run. The delayed case intercepted 375 tile requests before and 470 after. The original UI had no pavement arrow or dedicated exit label. First visibility is bounded by the sampling window. Chrome's projected position and feature counts are proxies for on-screen visibility and do not prove pixel-level rendering or field performance.

Lint, typecheck, the production build, and all 25 Playwright tests passed.
