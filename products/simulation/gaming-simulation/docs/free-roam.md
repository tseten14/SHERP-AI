# Ann Arbor Free Roam

Open **Gaming Simulation → Ann Arbor Free Roam → Play here** on local SherpAI to drive in the tab. The toolbar has pause, mute, fullscreen and exit. Click the road to focus the controls. Switching tabs pauses the game. A prompt reload can reconnect to the same drive. The pause menu follows the SherpAI theme selected at launch. Use **Launch Game** for the separate Metal window, the fly-through or the test track. The independent loopback launcher at `http://127.0.0.1:3267/local-games/gaming-simulation` also opens the separate window under **Drive Ann Arbor · Free Roam**.

| Control | Action |
| --- | --- |
| W/S or up/down | Accelerate, brake, then reverse |
| A/D or left/right | Steer |
| Space, H, L | Handbrake, horn, headlights |
| Left/right bracket | Toggle the corresponding turn signal |
| C, M, R | Change camera, expand map, recover to a nearby lane |
| F, F1, F11 | Cycle weather, display credits, toggle fullscreen |
| Esc | Pause, select car, graphics, traffic, audio or controls, resume or exit |
| Gamepad | Triggers operate pedals, left stick steers, A applies handbrake, Y changes camera, Back resets, Start opens pause |

The game opens maximized and pauses when it loses focus. The pause menu saves changes to the local Godot user directory. Reset defaults in the menu restores all game preferences. The launcher reset applies only to vehicle and graphics at the next launch. Auto starts with Cinematic at 120% render scale on Apple Silicon Metal. GPU timings control the 3D resolution with a 60 FPS target. Manual presets keep fixed resolution scales. Performance, Balanced and Quality retain the saved low, medium and high preset keys. The reference QA run selects Quality. Ultra and Cinematic are still available. Performance and Balanced reduce resolution and shadow detail. See [the city measurements](full-city.md) and [Metal profile](photorealism.md).

The native HUD shows engine FPS. Play here shows completed canvas submissions per second in the upper right. Display refresh can limit what you actually see. Rendering runs independently of the 60 Hz simulation. See the [Munger–Hadley drive](munger-benchmark.md) to reproduce both measurements.

The exterior, headlights, cabin, mirrors and camera share a visual pose interpolated between consecutive physics ticks. This smooths motion on high-refresh displays and can add up to one tick (16.67 ms) of visual delay. Steering, wheel raycasts, collisions, traffic and braking still use the live physics body. Resetting, changing vehicles and resuming discard the previous pose.

The default sedan has a 2.83 m wheelbase. Blender MCP authored the clear coat, lamp finish and wheel metadata in a versioned local project. The runtime animates individual wheels, brake and indicator lamps, scenery-relative chase and orbit cameras, and a separate cockpit with steering wheel and speed and RPM needles. The SUV and pickup use their own meshes and wheel anchors. The cabin is an original approximation.

Jolt integrates a rigid body at 60 Hz. Four wheel rays apply spring and damping loads, a friction-limited combination of lateral and longitudinal forces, speed-sensitive steering, braking and reverse. The automatic transmission uses six forward ratios. Godot's spatial audio players use locally baked WAV streams for engine, wind, tire slip, horn, rain, shifts and impact. Menu volume settings persist in the Godot user directory.

The [full city](full-city.md) has 115,294 directed lanes. The original district has 4,049. Traffic uses the mapped lanes, following gaps, stop dwell, two-axis signals, junction reservations and gap-checked lane changes. The map supplies signal locations. Timing is synthetic. Turn restrictions unsupported by the geographic importer remain recorded in lanes.json. Navigation meshes use the prepared path and apron triangles, mapped crossing corridors and building exclusions. The [pedestrian pool](people.md) blends walking, waiting and glancing poses on top of Godot navigation. Press F to cycle through Clear, Cloudy, Golden hour, Night, Rain, Light rain, Fog, Snow, Night rain and Twilight. All effects and spatial audio run locally. Rain retains its original reduced grip. The other new settings change the presentation and preserve the default handling.

## Rebuild and verify

From products/simulation/gaming-simulation on the prepared Mac, run:

```sh
D="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
G="$D/tools/Godot.app/Contents/MacOS/Godot"
"$D/envs/world/bin/python" worldbuild/free_roam.py
"$G" --headless --path native --script ../tests/roam_physics.gd
"$G" --headless --path native --script ../tests/roam_network.gd
"$G" --headless --path native --script ../tests/roam_lifecycle.gd
/usr/bin/sandbox-exec -f tests/offline.sb python3 tests/offline.py --roam
```

A full world build also runs the gameplay bake. It publishes the version-matched catalog after writing native models, navigation tiles and audio to a new directory. The Blender source and model checkpoints stay on the local SSD. To author a fresh sedan, start a separate factory Blender MCP instance named SherpAIFreeRoamVehicle, run worldbuild/flagship.py with the MCP Python client, then rerun the gameplay bake. Existing source projects are preserved.

## Phase 3 measurements

On the Apple M5 Pro, the Recast bake generated 30,266 polygons. Preparing the gameplay resources, including the flag­ship and three vehicle LOD pairs, took 5.19 seconds with staged sources. The native physics test reached 16.04 m/s in seven seconds, shifted up, reversed, steered and stopped against a wall without passing through it. The signal and lane test checked 380 phase samples and the successors of all 4,017 lanes. The Phase 3 lifecycle test exercised 24 assertions, including reset, vehicle selection, camera, pause, sound and native navigation.

In a representative 43-second 1920 × 1080 High run with external network access denied, the player drove 312.2 m across three physical cells. The stream peaked at 25 cells. NPC cars completed 72 lane segments and pedestrians reached six destinations. The recorded median and 95th percentile application-frame intervals were 8.61 and 9.82 ms. These application timings include window scheduling. GPU timing requires a separate instrumented rendering run. The local free-roam-qa directory contains twelve native frames and the JSON report.

The current driving envelope and grip curve are simulation tuning. Individual agents and signal phases are synthetic. The game uses native skinned playback and Godot particles. UniRig's CUDA pipeline, the standalone ozz tester and the Effekseer authoring tool do not run during gameplay. See the model evaluation and tool manifest for their measured roles.

[Street, vehicle and performance audit](gameplay-quality.md)
