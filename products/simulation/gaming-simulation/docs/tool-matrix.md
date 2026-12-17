# Gaming Simulation tool integration matrix

The local launcher starts Godot 4.8-stable, official arm64 build `6b1d9928daae3867beddb1110a99468b4b09cf34`, with Metal Forward+ and Jolt. The installed executable reported Jolt, Recast, FastNoise Lite and meshoptimizer in its component notices. The matching engine source pins each bundled version. The gameplay code paths and observed outputs below establish which parts execute. [Godot dependency revisions](https://github.com/godotengine/godot/blob/6b1d9928daae3867beddb1110a99468b4b09cf34/thirdparty/README.md) · [Machine-readable record](tools.json) · [Asset and license manifest](license-manifest.md)

Paths in monospace start under `products/simulation/gaming-simulation`, except for `$D`, the local game data root, and `$A`, its `ann-arbor` directory. `$R` denotes the folder selected by `$A/free-roam.json`. Test and asset counts below refer to the 15 December 2026 Ann Arbor bake. Full checkpoint revisions and checksums live in the model inventory. [Model pins](model-assets.json) · [Model measurements](model-evaluation.md)

## Native gameplay and navigation

| Component, source and license | Executed role and evidence | Resource effect and limits |
| --- | --- | --- |
| [Jolt Physics](https://github.com/jrouwe/JoltPhysics) 5.6.0, MIT | Godot's native 60 Hz physics world integrates the chassis and four wheel contacts in `native/free_roam/vehicle.gd`. The regression in `tests/roam_physics.gd` exercises acceleration, reverse, steering, braking, suspension and a wall impact. | The process pays for active bodies and wheel queries. The vehicle reached 16.04 m/s after seven seconds in the reference run. Handling is tuned for play. The separate 1.1.2 WASM package exercises a development fixture. |
| [Recast Navigation](https://github.com/recastnavigation/recastnavigation) 1.6.0, zlib | `native/free_roam/bake.gd` produces `$R/*.res` offline. Direct enumeration counted 85 nonempty navigation tiles and 30,266 polygons. `native/free_roam/people.gd` uses Godot NavigationServer3D during play. `tests/roam_nav.gd` checks tile crossing and an unreachable destination. | Precomputation avoids baking during play. Two navigation loads can run in parallel. The MIT-licensed npm wrapper 0.44.0 serves only the independent WASM experiment. |
| [FastNoise Lite](https://github.com/Auburn/FastNoiseLite) 1.1.0 with Godot patches, MIT | `native/ann_arbor/furniture.gd` varies instance colors with seed 251 at bake time. `native/free_roam/effects.gd` samples seed 241 to move local rain. `native/world/prepare.gd` makes the fixture texture. | One-dimensional spatial variation avoids streaming an animated noise field. The standalone JS 1.1.1 probe checks deterministic samples in `tests/tools.test.mjs`. Native noise cost was measured only within the rendering scenarios. |

## Offline asset production

These tools have contributed assets to the current local build. Reusing the prepared pack requires neither model inference nor an active Blender server. An initial full rebuild needs the staged inputs and separate authoring environments described in the world report. [World preparation](ann-arbor.md)

| Component, source and license | Executed role and evidence | Resource effect and limits |
| --- | --- | --- |
| [Blender MCP](https://github.com/ahujasid/mcp-for-blender) 2.6.6, GPL-3.0, with Blender 5.3.1 | The arm64 bridge assembled 88 GLBs with `worldbuild/blender_hub.py`. `worldbuild/flagship.py` set clearcoat, lamp finish and wheel metadata in a dedicated session. `$A/art/flagship.json` selects the GLB beside its source project. | Native playback consumes the baked sedan. The socket permits code execution, so it belongs in a separate authoring session. `scripts/blender_smoke.py` verified a saved project, GLB and reimport. |
| [Hunyuan3D-2](https://github.com/Tencent-Hunyuan/Hunyuan3D-2) source `f8db6309`, Mini Shape FP16 `f90a0f7d`, Tencent community terms | `worldbuild/cabinet.py` rendered the original reference. MPS generated a 76,072-triangle shape. `worldbuild/asset_library.py` produced the 1,900-triangle `$A/props/cabinet.glb`. `worldbuild/furniture.py` infers placement near signals. | The cabinet probe recorded 24.11 s inference plus export and 9.79 GB peak process RSS in `$A/props/mps.json`. CUDA texture extensions were omitted. Retaining the output imposes territorial limits. |
| [Poly Haven](https://polyhaven.com/license), CC0 1.0, checksum-pinned 1K inputs | `worldbuild/build.py` and `native/ann_arbor/pack.gd` consume the local materials, tree and HDR sky. The four original files match `assets.json`. Twelve tree resources match `worldbuild/tree-files.json`. | Instanced crowns and mipmaps control geometry and sampling cost. A single species illustrates several municipal records. Kiara 1 Dawn belongs to the Blender test. The city sky uses Kloofendal 48d Partly Cloudy. |
| [Terrain3D](https://github.com/TokisanGames/Terrain3D) 1.1.0-stable, MIT | A dedicated arm64 editor project runs `worldbuild/terrain_regions.gd`. `$A/terrain/terrain3d.f32` matched the 512 × 512 source elevation field byte for byte. `worldbuild/furniture.py` samples it for prop heights. | The four-region field occupies 1 MiB. Runtime terrain uses the prepared cell meshes. Grid spacing is 4 m. |
| [Material Maker](https://github.com/RodZill4/material-maker) 1.8, MIT | `worldbuild/materials.py` generated seven graphs and four maps per graph under `$A/materials`. `worldbuild/build.py` uses concrete grain and paint material inputs. `tests/inspect_materials.py` checks asset bindings. | The Vulkan authoring export produced valid files with cleanup warnings. Playback samples baked textures. Several alternate finishes remain authoring variants. |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) npm 1.3.0, MIT | `worldbuild/optimize.mjs`, `tree_lod.mjs` and `roam_models.mjs` simplify the 88 scene pairs, tree meshes and three articulated vehicle pairs. `$A/optimization.json` records per-cell results. | The middle tree drops from 18,686 to 4,836 triangles, with the detailed mesh retained up close. Finer instance batches improved geometry cost and increased draw calls. The measured transformation uses the offline npm package. |

## Alternatives and isolated experiments

These six tools fall outside the playable game's runtime requirements. The experiments remain available for comparison or for new source material.

| Component, source and license | Compatibility, test and output | Decision and cost |
| --- | --- | --- |
| [MapAnything](https://github.com/facebookresearch/map-anything) v1.1.3, Apache checkpoint `00f9c245`, Apache-2.0 | `scripts/model_probe.py` reconstructed three 224 px synthetic views on MPS in FP32 and exported 26,925 foreground points to `$D/model-tests/map/vehicle.ply`. | 3.52 s inference and export, 8.25 GB peak RSS. Camera travel was about 42% short. Without licensed overlapping street views the landmarks use GIS and procedural façades. |
| [UniRig](https://github.com/VAST-AI-Research/UniRig), [Articulation-XL](https://huggingface.co/VAST-AI/UniRig) revision `36842e2b`, MIT | Review identified CUDA, spconv, flash-attn and compiled PyG operations. The checkpoints were evaluated from metadata. There was no local inference run. | Download estimate 5.815 GB. The alternative in `worldbuild/asset_library.py` validated three existing 55-bone rigs with five joint checks each. `$A/library-report.json` retains the results. |
| [Wicked Engine](https://github.com/turanszkij/WickedEngine) 0.72.159 nightly `7888a999`, MIT | `benchmarks/wicked.lua` ran the upstream vehicle scene on Metal. `$D/tools/optional/wicked/benchmark.txt` records 11 objects, 120 frames, 8.289 ms median and 9.098 ms p95. | The editor workload lacks the Ann Arbor streaming and physics stack. It provides a backend check only. |
| [Effekseer WebGL](https://github.com/effekseer/EffekseerForWebGL) `accb827e`, MIT | `benchmarks/particles.mjs` rendered 4,110 lit pixels from the upstream ring in a development WebGL fixture. The cached sample is under `$D/art/phase1/particles`. | Software WebGL offers no native Metal compositing measurement. The approved Godot particle system supplies rain, spray, slip, exhaust and impact effects. |
| [Voxel Tools](https://github.com/Zylann/godot_voxel) 1.7, custom Godot 4.7.2, MIT | `tests/voxel.gd` changed collision height from −0.02 to −3.98 m. `worldbuild/voxel_study.gd` built a 2,376-triangle Transvoxel study in `$A/terrain/campus-voxel-study.res`. | A separate engine build was needed. Surface cells already provide a collision mesh. A second editable volume would increase the runtime footprint. |
| [ozz-animation](https://github.com/guillaumeblanc/ozz-animation) 0.17.0, MIT | The arm64 executable compiled from `tests/sample_pose.cc` sampled 18 joints on the upstream robot clip. It generated no city asset. | The three production rigs retain their glTF walk and idle clips. Godot AnimationPlayer blends them and suspends evaluation beyond 100 m. The native C++ probe was independent. |

## Reproduce the optional probes

Run from products/simulation/gaming-simulation. Generated Blender, Godot and browser products stay in ignored generated directories or the external data root. The Blender bridge requires a graphical Blender instance. Its upstream add-on rejects background mode. Reopen Codex to discover the registered tools if necessary. For routine use enable **Preferences → Add-ons → MCP for Blender**, then open its sidebar and choose **Start MCP Server** if the loopback listener is stopped.

| Tool | Command or fixture | Observed output |
| --- | --- | --- |
| Blender MCP | Install Blender 5.3.1. Run `codex mcp add blender -- uvx mcp-for-blender`, `uvx mcp-for-blender install-addon` and `codex mcp list`. Launch a separate factory instance as shown below, then run `uv run --with mcp python scripts/blender_smoke.py`. | Upstream MCP server 2.6.6 inspected the scene, created the beacon, set its material, light and camera, wrote a 118,731-byte blend, 70,488-byte GLB and 137,483-byte PNG. GLB was reimported and mesh data checked. |
| Poly Haven | `Blender -b --factory-startup --python-exit-code 1 --python scripts/material.py` | Kiara dawn environment and asphalt color, roughness and normal maps loaded at 1K. Wrote asphalt.blend. Blender warns that use_nodes will change in 6.0. |
| Three.js and JS/WASM | `npm ci && npm test && npm run benchmark` | Repeatable noise, mesh LOD reduction, Recast bake and agent arrival, Jolt gravity, contact and wheel settings. Generated block.png with 242 draw calls and 2,972 triangles in the recorded final frame. |
| Effekseer | `node benchmarks/particles.mjs` | 4,110 nonblack pixels from the upstream ring effect on WebGL. Pinned sample and libraries are downloaded for this development probe only. |
| Terrain3D | Extract v1.1.0-stable into a disposable Godot project. Register res://addons/terrain_3d/terrain.gdextension in .godot/extension_list.cfg or open the project in the editor. Copy tests/terrain.gd to that project. Set GAMING_TERRAIN_PNG to an absolute output path, then run `Godot --path PROJECT --script res://terrain.gd`. | Saved a Metal-rendered terrain PNG, center elevation 4.1865 m. Unsaved editor texture warning. |
| Voxel Tools | Use release v1.7 macOS custom editor, including its nested archive. Copy tests/voxel.gd into a disposable project and run `Godot --headless --path PROJECT --script res://voxel.gd`. | Physics ray intersected the ground at 0.02 m before and −3.98 m after excavation. |
| Material Maker | With a local output directory, run `"Material Maker" --export-material --target Blender -o OUTPUT ABSOLUTE_PATH_TO_asphalt.ptex`. | 1.6 MiB asphalt albedo PNG. Upstream exporter logged a resource cleanup warning after output. |
| ozz-animation | Build upstream tag 0.17.0 using the commands below. | Sampled 18 joints at the midpoint of the matching robot animation on arm64. |
| Wicked Engine | Download official artifact **Editor (Mac OS)** from run 49612623947. In an isolated directory place vehicle_test.wiscene from the matching revision 7888a999cef4b3e8fd8d335b1083f4da74d8a678 beside Editor_MacOS. Copy benchmarks/wicked.lua as startup.lua and run `./Editor_MacOS alwaysactive`. | Metal initialized. The first run paused when the window became inactive. The active run produced benchmark.txt and exited. Asset is an upstream development test fixture. |
| Model probes | See model-evaluation.md and the pinned model-assets.json. | Both approved models ran on MPS and exported inspectable geometry. The local Blender deformation fixture passed. |

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
DISABLE_TELEMETRY=true "$B" --factory-startup --addons blender_mcp \
  --python-expr "import bpy; bpy.context.scene.name='GamingFoundationFixture'; bpy.ops.blendermcp.start_server()"
```

```sh
# O contains the upstream 0.17.0 source tree.
cmake -S "$O" -B "$O/build" -Dozz_build_tools=OFF -Dozz_build_samples=OFF -Dozz_build_tests=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build "$O/build" --target load_from_file -j4
clang++ -std=c++17 -I "$O/include" tests/sample_pose.cc "$O/build/src/animation/runtime/libozz_animation_r.a" "$O/build/src/base/libozz_base_r.a" -o "$O/sample-pose"
"$O/sample-pose" "$O/media/bin/robot_skeleton.ozz" "$O/media/bin/robot_animation.ozz"
```
