# Reality View

Open **Workspaces → RealWorld Simulation** and choose **Reality View** under **Rendering profile**. Use **Ann Arbor scenes** to jump to the Diag, downtown, two landmark structures or a neighborhood. In Drive, open **Tracking camera** to adjust the height and viewing angle. **Show viewport overlays** controls map labels, the minimap, telemetry widgets, the planned road route and simulated perception. Driving, recording and route playback continue when the overlays are hidden.

Reality View starts automatically on recognized desktop graphics hardware. Smaller displays, unrecognized adapters and software renderers start in Balanced. A manual profile choice is saved in this browser. Recovery after a graphics context loss starts in Balanced. Performance, Balanced and Ultra remain available, along with the existing Sharp profile.

[Visual comparison](comparison.jpg) · [Downtown traffic recording](traffic.webm) · [Phone controls](phone.jpg) · [Geographic capture and rights](capture-data.md) · [Technology evaluation](design-and-reconstruction.md)

The [ground rendering comparison](ground-comparison.jpg) shows the same camera positions before and after the subsequent terrain update. It covers the brick Diag, Main Street and the campus overview. After the ground update, the same 1280 × 800 Metal harness recorded 60 FPS in the short campus Overview, Drive and Drone samples (95th-percentile frame intervals of 16.7, 16.7 and 16.8 ms). The benchmark tables below describe the original Reality View release. The [ground asset notes](../../apps/web/public/realworld/REALITY_ASSETS.md#ground-rendering) document the later surface estimates and surrounding elevation grid.

## What changed

| Layer | Implementation |
| --- | --- |
| Geographic foundation | The existing metre-based map frame, streaming windows, roads, sourced footprints, terrain and navigation remain authoritative for location and movement. Selected local roofs now have measured relief. Drone contact uses the same triangles as the rendered roofs. Seven buildings qualified in the archived 2 km test; records that fail the geometry or height checks retain the previous model. |
| Static scenery | Downtown and campus have a higher-resolution 2024 NAIP ground and roof photograph. A 2016 airborne LiDAR survey supplies roof slopes and observed canopy structure. Foliage retains mapped trunk positions, uses measured crown dimensions when a match passes the spatial checks and uses textured layers for the close view. The inspector gives the geographic source and asset-loading status. |
| Buildings and surfaces | The renderer differentiates masonry, stone, retail glazing, industrial siding and office windows. Photographed materials, estimated frame and interior depth, per-building variation and region-specific roof detail break up repeated flat surfaces. Mapped street furniture has tapered poles, cast hydrants, slatted seating, bent bicycle racks and more legible silhouettes. Parking and roads use photographed roughness. Crosswalks retain source-supported markings. |
| Motion and lighting | The follow camera damps heading and adjusts to vehicle speed, terrain, walls and trunks. Wheels, steering, braking, indicators, suspension and night headlamps respond to movement. Pedestrians articulate their limbs with distance traveled. Traffic identity, pose and gait can transfer through shared directed road or footpath edges. HDR image-based lighting, window emission, mapped lamp positions, cloud/leaf motion and a limited planar reflection pass supply environmental cues. Rain reflections update at most 6.25 times per second at 320 × 180 on eligible desktop views. |
| Interpretation | Real observations, registered historical samples, inferred roof/facade properties and dynamic scenario actors have different meanings. Labels, navigation and the existing simulated sensor layer can be inspected or turned off. Buildings and roads remain selectable using the geographic model. |

The lead integrated the rendering controls, mapped fixtures and lighting, prototyped alternative representations and ran the benchmarks. Specialized agents owned reconstruction and geospatial ingestion, materials and environmental assets, animation and camera behavior, and independent cross-browser stability testing. [Asset licenses and bake instructions](../../apps/web/public/realworld/REALITY_ASSETS.md)

## Visual verification

The ten paired scenarios use the same requested Ann Arbor coordinates, movement mode, time of day, weather, scene radius and viewport. The moving-camera clips use the same input sequence; the new camera rig and frame scheduling can change the realized viewpoint. Each directory includes the original 1280 × 800 images, recordings of the 3D buffer, actual actor coordinates, draw statistics and browser results. [Previous build](before) · [Reality View](after) · [Scenario harness](capture-scenes.mjs)

A second four-scene series isolates changes in geometry, materials and lighting. The headless harness records the old renderer's camera position, quaternion and projection matrix, then renders the new world with **those exact camera parameters**. The output captures the WebGL buffer with geographic labels excluded. The harness asserts that the matrices match before recording the frame. [Camera matrices](matched/camera-matrices.json) · [Harness](match-camera.mjs)

| Fixed camera | Previous renderer | Reality View |
| --- | --- | --- |
| University campus | [Before](matched/campus-before.jpg) | [After](matched/campus-after.jpg) |
| Main Street, daytime | [Before](matched/main-street-before.jpg) | [After](matched/main-street-after.jpg) |
| Main Street, rain | [Before](matched/rain-before.jpg) | [After](matched/rain-after.jpg) |
| Main Street, night | [Before](matched/night-before.jpg) | [After](matched/night-after.jpg) |

Reviewing the street-level images prompted changes to canopy representation, trunk anchoring, crosswalk surfaces and wet pavement. A separate moving-traffic recording shows pedestrians crossing, an oncoming vehicle and the chase camera passing a tree. [Recording](traffic.webm) · [Recording harness](record-traffic.mjs)

## Scope of the representation

The most detailed aerial coverage spans part of central Ann Arbor. The high-detail canopy covers a smaller campus area, and roof reconstruction depends on both survey coverage and a matching footprint. The 2016 elevations, 2024 photographs, 2022 building color estimates and mapped features describe different dates. Street-facing façades, window interiors, lighting, wheel/suspension response, weather and traffic are illustrative. Municipal tree records do not establish the appearance of a particular tree today. Cloud/thunderstorm physics, real-time street reconstruction, field-calibrated sensor imagery and a citywide multi-view model remain outside this release.

The next visual accuracy improvement would come from a redistributable multi-view street survey of the same blocks, with camera poses, dates, privacy treatment and control points. The resulting meshes or splats could be tested against these fixed camera views and compared against held-out photographs. Current visual comparisons measure the change between renderers; they cannot establish street-level photographic accuracy.

## Performance and verification

These local headless Chromium measurements use a 1280 × 800 window at device pixel ratio 1, the inspector open, the same 500 m campus scene, and 3.2 seconds of sampled animation-frame intervals per stationary camera after settling. The application may reduce its drawing buffer in Balanced and Reality View. Chrome and the display cap the fastest samples near 60 FPS. Results for short stationary windows do not describe every moving street scene.

| Build / driver | Profile | Overview FPS | Drive FPS | Drone FPS | Drive p95 frame interval | Drive tracked GL allocation | Drone key to published position |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous / Metal | Balanced | 60.0 | 60.0 | 60.0 | 16.8 ms | 58.7 MiB | 556 ms |
| Previous / Metal | Ultra | 60.0 | 60.0 | 60.0 | 16.8 ms | 62.8 MiB | 597 ms |
| Reality release / Metal | Performance | 60.0 | 60.0 | 60.0 | 16.7 ms | 60.9 MiB | 462 ms |
| Reality release / Metal | Balanced | 60.0 | 60.0 | 60.0 | 16.7 ms | 62.3 MiB | 545 ms |
| Reality release / Metal | Ultra | 60.0 | 60.0 | 60.0 | 16.7 ms | 66.3 MiB | 430 ms |
| Reality release / Metal | Reality View | 60.0 | 60.0 | 60.0 | 16.7 ms | 142.9 MiB | 563 ms |
| Reality release / SwiftShader | Performance | 7.5 | 16.4 | 18.9 | 66.7 ms | 60.9 MiB | 624 ms |
| Reality release / SwiftShader | Balanced | 7.3 | 16.1 | 18.5 | 66.7 ms | 62.3 MiB | 654 ms |
| Reality release / SwiftShader | Reality View | 6.5 | 8.5 | 11.8 | 133.3 ms | 142.9 MiB | 592 ms |

The allocation probe counts instrumented buffer uploads, recognized immutable texture storage and renderbuffers belonging to the simulation canvas. Default framebuffers, untracked formats, program binaries, driver storage and other browser memory are excluded. The interaction figure includes Playwright scheduling, the HUD publication interval and coordinate rounding. During the Reality View Drive run, the browser reported 4.72 MB of encoded asset bodies. The slowest recorded request took 11 ms. These measurements include cache reuse on a local server. A remote user's cold-start download time remains unmeasured. [Previous Metal](baseline-allocations.json) · [Current Metal](metal.json) · [Software](software.json) · [Diagnostic harness](profile-renderer.mjs)

All ten final desktop scenarios measured 60 FPS during the capture windows. The browser recorded zero page exceptions or WebGL shader errors during those captures. The software renderer measured 8.5 FPS while driving in Reality View, compared with 16.1 FPS in Balanced. [Previous results](before/results.json) · [Reality View results](after/results.json) · [Software benchmark](software.json)

The accessibility scan exercised the open Reality View inspector and camera controls at 320, 390, 768 and 1,440 pixels. It found zero automated WCAG A/AA violations in the tested shell and zero clipped profile or command-bar controls. Verification used headless browsers on the Mac. Extended sessions on physical phones and a manual screen-reader audit remain untested. [Layout results](accessibility.json) · [WebKit and resource-lifecycle checks](stability.md)

The production build, TypeScript check and ESLint passed. All 93 Playwright tests passed in 2.1 minutes, including scene streaming, camera and vehicle movement, roof contact, map recovery, imagery failure and recovery, and navigation across modules. Two independent headless WebKit runs also exercised camera and profile changes. All 32 archived JPEGs opened successfully, and all 21 recordings decoded through their final frames (1,309 frames total).
