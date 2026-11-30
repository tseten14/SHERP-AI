# Matched rendering measurements

Production build IDs were `X1IoUEB1ySzhBrVrO2EWM` (Reality View) and `CrDs2QxO42Kv_oGJkq89H` (Reality+). Chromium 159.0.8154.6 used the same saved camera, CSS viewport, field of view, scene center, weather and simulated local hour for each comparison. The columns show baseline → candidate.

| View | Submitted FPS | p50 frame ms | p95 frame ms | p99 frame ms | 1% low FPS | GPU main-draw p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| downtown | 60 → 60 | 16.7 → 16.7 | 17.5 → 16.9 | 17.8 → 17 | 49.3 → 58.7 | 2.92 → 5.55 |
| main-storefront | 59.6 → 60.1 | 16.7 → 16.7 | 17.3 → 17.5 | 18.5 → 17.7 | 30 → 56.3 | 2.93 → 5.82 |
| campus | 60 → 60 | 16.7 → 16.7 | 16.9 → 16.9 | 17.2 → 17 | 57.8 → 58.3 | 2.38 → 4.37 |
| residential | 60 → 60 | 16.7 → 16.7 | 17.1 → 17.5 | 17.2 → 17.6 | 57.5 → 56.7 | 4.26 → 4.88 |
| highway | 60 → 60 | 16.7 → 16.7 | 17.2 → 17.1 | 17.4 → 17.4 | 57.3 → 57.1 | 2.23 → 2.52 |
| fuller-bridge | 60 → 60 | 16.7 → 16.7 | 17.1 → 17.4 | 17.3 → 17.7 | 57.3 → 56.5 | 3.24 → 1.86 |
| fuller-oblique | 60 → 60 | 16.7 → 16.7 | 17.5 → 17.3 | 17.7 → 17.7 | 56.5 → 56.2 | 3.69 → 2.36 |
| briarwood-parking | 60 → 60 | 16.7 → 16.7 | 17 → 17.3 | 17.4 → 17.5 | 57.3 → 57 | 7.1 → 3.83 |
| campus-aerial | 60 → 60 | 16.7 → 16.7 | 17.1 → 17.3 | 17.5 → 17.8 | 57.1 → 56.2 | 4.68 → 4.9 |
| wet-street | 60 → 60 | 16.7 → 16.7 | 17.2 → 17.5 | 17.6 → 17.8 | 56.7 → 56.2 | 3.52 → 4.95 |
| night-street | 60 → 60 | 16.7 → 16.7 | 17.3 → 17 | 17.7 → 17.6 | 56.5 → 56.8 | 4.81 → 6.1 |

| View | Draw calls | Triangles | GPU geometries / textures | Used JS heap MiB | Location acquisition ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| downtown | 358 → 308 | 484,145 → 523,961 | 293 / 44 → 228 / 51 | 134.4 → 167.8 | 904 → 768 |
| main-storefront | 313 → 327 | 511,302 → 544,877 | 470 / 47 → 549 / 62 | 149.6 → 399.9 | 612 → 414 |
| campus | 335 → 296 | 449,284 → 481,169 | 347 / 47 → 627 / 51 | 202.2 → 237.1 | 498 → 543 |
| residential | 344 → 284 | 477,329 → 493,830 | 277 / 53 → 329 / 56 | 244.1 → 305.6 | 911 → 737 |
| highway | 179 → 197 | 224,755 → 221,402 | 206 / 48 → 168 / 51 | 269.8 → 317.8 | 542 → 560 |
| fuller-bridge | 150 → 174 | 342,698 → 345,820 | 274 / 48 → 239 / 52 | 310.4 → 341.8 | 596 → 642 |
| fuller-oblique | 249 → 236 | 384,498 → 356,173 | 272 / 33 → 271 / 54 | 105.0 → 331.2 | 689 → 1,228 |
| briarwood-parking | 270 → 274 | 444,150 → 448,399 | 270 / 55 → 236 / 59 | 186.9 → 223.1 | 732 → 728 |
| campus-aerial | 522 → 544 | 518,544 → 570,123 | 659 / 55 → 644 / 59 | 265.1 → 286.6 | 381 → 495 |
| wet-street | 370 → 314 | 486,386 → 524,528 | 348 / 56 → 318 / 60 | 303.8 → 373.5 | 917 → 514 |
| night-street | 358 → 323 | 403,758 → 443,952 | 298 / 55 → 275 / 59 | 276.7 → 418.5 | 1,350 → 1,052 |

The display viewport was fixed at 1280 × 800 CSS pixels and DPR 1. Native canvas frames retain application-selected adaptive rendering resolution. The following matched views had different internal image dimensions: downtown (1216 × 644 → 1280 × 678).

Median sampled JavaScript heap across views increased from 244 to 318 MiB. The largest cumulative set of recorded real-world assets/API responses increased from 10.72 MiB (77 entries) to 12.32 MiB (178 entries). These are encoded same-origin resources, excluding responses outside the filter and byte counts the browser does not expose.

The first ready canvas took 3,145 ms on the baseline and 1,829 ms on the candidate. These are single loopback loads. Driver caches, browser cache and first shader compilation affect them. Added resource bytes are visible in the Resource Timing entries for each scene. Geometry and texture counts are Three.js resources. The browser does not expose total dedicated GPU memory. The JavaScript heap includes runtime allocations and garbage-collection fluctuations.

Frame samples last 2.5 seconds per scene after settling. FPS is the measured interval between actual main-scene draw submissions. The 1% low is 1,000 divided by the mean slowest 1% frame duration. `EXT_disjoint_timer_query_webgl2` measures sampled main draws on the GPU and discards disjoint results. It excludes earlier offscreen passes such as reflections. No synthetic benchmark measures the full production experience. Local activity, including the endurance browser, can influence individual samples.

[Baseline JSON](scenes/before/metrics.json) · [Candidate JSON](scenes/after/metrics.json) · [Camera matrices](scenes/camera-poses.json) · [Capture script](qa-scenes.mjs)
