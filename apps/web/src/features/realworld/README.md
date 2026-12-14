# Driving Simulation

This folder owns the route-driven Three.js scene at `/maps/realworld-simulation`. The [workspace shell](../../components/workspace/shell.tsx) loads the [client entry](../../app/(workspace)/maps/realworld-simulation/client.tsx). The separate [World Simulation engine](../../../public/gaming-simulation/js/) handles free movement.

## Follow a drive through the source

| Task | Start here | Follow the data |
| --- | --- | --- |
| Change a control or default | [simulator.tsx](simulator.tsx) | The desk owns route requests and UI state. [render-preference.ts](render-preference.ts) reads saved online quality. [scene-input.ts](scene-input.ts) binds camera and restart shortcuts. |
| Diagnose a missing scene | [world.worker.ts](world.worker.ts) | [sources.ts](sources.ts) acquires inventory. [terrain.ts](terrain.ts) samples elevation. [geometry.ts](geometry.ts) builds roads, buildings, the shared surface grid and collision data. |
| Inspect an offline trip | [detail-scene.ts](detail-scene.ts) | Saved geometry has its own radius and revision. [offline-pack.tsx](offline-pack.tsx) verifies the street graph. [offline-network.ts](offline-network.ts) plans the car route. |
| Check a path against map data | [route-coverage.ts](route-coverage.ts) | [route-lanes.ts](route-lanes.ts) aligns provider paths to lanes. [route-profile.ts](route-profile.ts) supplies travel timing. [route-guidance.ts](route-guidance.ts) draws the pavement cues. |
| Trace a stop or collision | [explorer.ts](explorer.ts) | `tick` combines [junction claims](route-junctions.ts), [hazard prediction](driving-decisions.ts) and [ambient actors](traffic-network.ts). `animate` interpolates the resulting poses. |
| Investigate frame stalls | [render.ts](render.ts) | [mesh-upload.ts](mesh-upload.ts) prepares worker batches. [streaming.ts](streaming.ts) ranks uploads and picks the next window. [instance-upload.ts](instance-upload.ts) limits attribute updates. |
| Compare a run | [session-trace.tsx](session-trace.tsx) | Use the session recorder for a geographic track and **Data & performance** for timing. [Benchmark instructions](../../../../../docs/DRIVING_INTELLIGENCE.md#reproduction-and-evaluation) cover repeatable local runs. |

## Boundaries worth preserving

- API locations are WGS84 `[longitude, latitude]`. [geo.ts](geo.ts) converts them to local metres with X east, Y up and Z south. A streamed window changes the origin. Keep both interpolation poses and camera targets in the same frame.
- The [simulation clock](simulation-clock.ts) advances every actor in 1/60 s steps. Playback rate changes the number of steps. Use wall time for camera smoothing and rendering budgets.
- [campus-landmarks.ts](campus-landmarks.ts) also feeds the standalone World engine through [prepare-world.mjs](../../../scripts/prepare-world.mjs). Its browser copy is transpiled in isolation. Keep runtime dependencies out of that module.

[Run the simulations](../../../../../docs/REALWORLD_SIMULATION.md) · [Architecture](../../../../../docs/architecture/REALWORLD_SIMULATION.md) · [Driving tests](../../../tests/driving/)
