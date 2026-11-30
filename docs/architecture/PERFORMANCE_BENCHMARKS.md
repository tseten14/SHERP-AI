# Performance benchmarks

These numbers were measured in the browser on 2026-11-30. They are not a CI gate. `performance.memory` was not exposed. Repeating the drive is required before quoting them again.

Scene: Reality View, chase camera, Car, downtown Main and Liberty, about -83.74865, 42.27952, unless noted.

| Run | Frames | Median | p95 | p99 | Max | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Moving, 1×, about 43 m | 660 | 8.3 ms | 8.9 ms | 9.2 ms | 9.4 ms | 0 frames over 33 ms |
| Stationary, same session | 299 | 8.3 ms | 9.2 ms | 9.4 ms | 9.4 ms | 0 frames over 33 ms |
| Moving, 2×, about 97 m | — | 8.3 ms | 8.9 ms | 9.3 ms | 1016.2 ms | One spike while the next area loaded |
| After darker asphalt and 2048 shadows, about 24 m | 480 | 8.3 ms | 9.2 ms | 9.4 ms | 9.4 ms | 0 frames over 33 ms |
| HUD with Florence notes open | — | 8.3 ms | 9.4 ms | 9.4 ms | — | 120 fps, 488,445 triangles. Notes are cached text. |

Triangle counts near 488k to 499k are scene stats from that HUD, not a model mesh. The withheld DA3 sheet and the TripoSR chair were not in the draw.

Inference times are in [HARDWARE_COMPATIBILITY.md](HARDWARE_COMPATIBILITY.md). They are offline. They are not frame time.
