# Reality View stability checks

Two runs exercised the production build in headless WebKit 27.2 on macOS. The viewport was 1060 × 700 CSS pixels. WebGL 2 reported an Apple GPU. Each run opened the campus simulation, then completed four cycles through Reality View, driving in rain and clear weather, drone mode, the Low profile, and Overview.

The geographic center stayed fixed across all four cycles. The second run also compared the canvas DOM object at every Overview checkpoint and listened for WebGL context loss. The same canvas remained mounted. The browser reported zero context losses, page exceptions or Three.js/WebGL errors.

| Low/Overview checkpoint | Buffers | Textures | Framebuffers | Renderbuffers | Programs |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 1,764 | 24 | 46 | 0 | 85 |
| 2 | 1,767 | 24 | 46 | 0 | 94 |
| 3 | 1,767 | 24 | 46 | 0 | 94 |
| 4 | 1,767 | 24 | 46 | 0 | 94 |

Counts measure successful WebGL object creation minus explicit deletion on the simulation canvas. Both runs yielded the same totals. Allocations stabilized after the second checkpoint. These counters do not measure memory in bytes, graphics driver caches or behavior during an hours-long session.

In Reality View, geographic search moved the scene to 42.26685° N, 83.72975° W. The displayed survey point count dropped to zero outside the capture area. Returning to the initial campus scene restored 28,211 historical LiDAR points on both runs.

A separate failure-path check forced three consecutive imagery and slope texture failures, followed by successful loads and scene disposal. The earlier implementation retained six failed texture wrappers and disposed each a second time during teardown. With shader slots owning only successfully loaded textures, all eight textures received exactly one disposal event. A second scene closed before its two loads completed and both arriving textures also received exactly one disposal event. The browser regression exercises three failed imagery requests before recovery.

To repeat the WebKit checks, start the web app and pass its local origin. The script prints measured object counts and exits with an error on failed assertions.

```sh
node docs/project-reality/check-stability.mjs http://127.0.0.1:3152
```
