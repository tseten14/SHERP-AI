# Ann Arbor ambient population and building clearance

Across ten 250 m simulation windows, the first run recorded **9,052 building-body overlaps in 588,376 actor poses**. The same scenario with terrain-aware clearance recorded **zero in 587,230 poses**, including 2,625 distinct actor tracks across the ten windows. One pose is one actor at one sampled time. A stopped actor can produce repeated contact samples. The first run had 298 separate tracks with at least one contact.

## Geographic results

Moving vehicles, pedestrians and parked vehicles use the final run’s initial counts. Contact samples include the body extending into a building even when its center is outside. [Window coordinates](./geography-sites.json) · [Before measurements](./geography-before.json) · [After measurements](./geography-after.json)

| Location | Moving vehicles | People | Parked | Building colliders | Before contacts | After contacts | After actor poses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Main/Huron | 64 | 80 | 32 | 232 | 1,012 | 0 | 63,536 |
| Campus Diag | 56 | 80 | 16 | 113 | 1,367 | 0 | 53,750 |
| Burns Park | 64 | 80 | 32 | 381 | 1,293 | 0 | 63,536 |
| South University | 64 | 80 | 26 | 152 | 1,042 | 0 | 61,370 |
| Michigan Stadium | 64 | 80 | 32 | 119 | 1,266 | 0 | 63,536 |
| Briarwood parking | 64 | 80 | 32 | 124 | 680 | 0 | 63,536 |
| Plymouth/Green | 64 | 80 | 32 | 28 | 328 | 0 | 63,536 |
| M-14/US-23 | 90 | 0 | 0 | 0 | 0 | 0 | 34,602 |
| State/Liberty | 64 | 80 | 20 | 163 | 1,511 | 0 | 59,180 |
| West-side residential | 74 | 80 | 14 | 283 | 553 | 0 | 60,648 |

All ten windows used the released city inventory served through local PostGIS and returned complete feature responses. Terrain tiles decoded successfully in every window. The M-14/US-23 ramp window contained no building colliders, pedestrian paths or parking population. The vehicle-only result is consistent with that window’s contents.

The parked ride-plane check covered 236 initial parked vehicles. Across four approximate wheel supports per vehicle, the largest absolute difference between the slope-adjusted vehicle support plane and the triangulated terrain was **0.042 m**, at Plymouth/Green. Terrain grades reached **20.93%** in the west-side window. These measurements describe the terrain mesh. Pavement-scale grade and the surveyed slope of each individual parking bay remain unknown.

## Method

The audit loads each window through the application’s inventory and terrain tile endpoints. It runs the production inventory normalization, terrain interpolation, scene geometry, object classification, directed traffic graph, fleet dimensions and collision code. Sharp supplies the RGBA pixel buffer for the same Terrarium decoder used in the browser. Each run sets weekday 17:00 demand, busy vehicle, parking and pedestrian controls, a 250 m activity radius, a 96-vehicle limit and an 80-pedestrian limit. Simulation advances at 60 Hz for 90 seconds. The audit samples the initial frame and every 250 ms thereafter.

At each sampled pose, the audit checks the actor's oriented capsule against building polygons, courtyard holes and vertical extent using the local terrain and road deck. Probes include both capsule ends and use at most 0.5 m longitudinal spacing. All resulting coordinates and ground samples were finite and remained inside the scene bounds with a 6 m outer-lane allowance. Frozen or ended trips remain eligible for checking.

The first run exposed cases where a mapped path intersects a building, a render lane brings the body near a facade, or the front of a turning vehicle cuts inside the footprint. The revised network checks viability on construction, validates spawn and rebased poses, and rechecks nearby structures during movement. On an incompatible path, a trip ends at its last clear pose. A new actor may later enter an eligible path away from the observer. An elevated structure permits passage when the actor fits underneath. An automated regression exercises the same structure on two terrain heights.

The baseline represents the local implementation immediately before adding building clearance. The active closure snapshot, app version, geographic inputs, activity settings and simulation duration were otherwise the same. The time-sampled check exercises the released model and its capsule approximation. It does not establish external survey accuracy, exact visual mesh clearance, field parking occupancy or contact-free operation at every possible pose. Browser rendering and performance measurements are documented separately. [Browser verification](./verification.md)

## Reproduction

With the project dependencies installed and the local application running, execute the following from the repository root. The command exits with an error for a missing terrain window, invalid pose or sampled building-body overlap.

```shell
node docs/ambient-traffic/audit-geography.cjs http://127.0.0.1:3172 /tmp/sherpai-geography.json
```
