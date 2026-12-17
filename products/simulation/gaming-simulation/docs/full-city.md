# Ann Arbor on the personal Mac

## Playing

Start SherpAI locally. Choose **Gaming Simulation → Ann Arbor Free Roam → Launch Game**. The prepared Mac can also run **Play Ann Arbor.command** from the private Ann Arbor folder in Finder. The signed-in **Download Game** dialog can copy the local ZIP. Extract it once and keep the folder together. This is a local Godot project with its signed engine and a command launcher. It has no separate notarized game installer.

Allow about a minute on the first launch. A fresh copy took 42.2 seconds to become playable on the test Mac. Later launches can reuse the local graphics cache.

The native game runs without SherpAI when launched from that folder. Neither launch path runs a world builder, retrieves tiles, invokes a model, or starts a capture job. The GPU draws the current view while driving. Focus loss pauses driving. Exit the native game to stop frame rendering.

Keep graphics on **Auto**. On Apple Silicon Metal this starts at Cinematic with 120% 3D scale, 8,192-pixel directional shadows, ambient occlusion, indirect light, screen-space reflections, TAA and 2× MSAA. Rendering is uncapped by the game. Display synchronization still applies to the native window. The [Munger benchmark](munger-benchmark.md) measures application and web delivery rates separately. Automatic scaling keeps its 16.67 ms GPU budget. The controller measures GPU time, ignores missing samples and allows settling after a change. It reduces the 3D scale after sustained pressure and raises it after six windows of projected headroom. The range is 65–120%. Screen text, physics, materials and detail distances stay unchanged. The native pause menu also offers fixed Cinematic. That choice can cost frame rate on a Retina display.

## What the map contains

The 2025 Census place for Ann Arbor, Michigan, GEOID 2603000, covers 75.832217 km² in EPSG:32617. The union of the installed cells leaves zero square metres uncovered. It spans 91.3408 km² including a 220 m margin and whole intersecting cells. This tests the incorporated city boundary. It excludes the wider metro area as a coverage target.

| Layer | Checked result |
| --- | --- |
| Geographic cells | 3,568 squares of 160 m, each with near and distant scenes |
| Preserved downtown art | 51 original cells with updated elevations and foliage, plus the rebuilt perimeter |
| Local road and path sources | 32,967 features |
| Mapped buildings and trees | 33,736 footprint records and 78,288 tree records before decoration |
| Motor network including the buffer | 1,256.57 km of distinct motor edge records, 115,294 directed lane segments after access filtering |
| Navigation | 6,031 crossing edges and 2,734 cells with baked walking regions |
| Raster inputs | 32 checked USGS 3DEP and USDA NAIP tiles, 97,276,168 bytes |
| Runtime assets | 700,646,056-byte city pack plus 2,751 checked gameplay files |
| Private standalone folder | 2,879 checksummed files, about 908 MB expanded, 749,147,370-byte ZIP |

A local MBTiles snapshot supplies geometry and OSM attributes. The builder uses a read-only connection. The original precise pilot coordinates and elevation samples take precedence where available. Regional elevation has 3.25 m sample spacing and the prepared aerial mosaic has 1.625 m spacing. Outside the core the terrain, paving, paint and water use one grid of triangular planes. A shared lane section places paint, and junction masks keep stripes off crossings. House ridges follow the footprint orientation. Roofs and terrain carry aerial colour. A seeded forest fill supplements mapped trees.

See [pedestrians](people.md) for the local character bake, motion checks and current performance figures. See [building and tree detail](streets.md) for the municipal height matches, individual downtown façades and 11 tree growth forms. Street-facing materials, unmeasured buildings, tree dimensions, weather and residential details are estimates. Buildings can repeat. Aerial coverage does not establish exact façade appearance. Outside the original pilot, the road surface follows the elevation model, including grade-separated roads. Overpasses and tunnels can therefore meet at the same height. Some roads and walking islands are disconnected. The source analysis found 18 unsupported turn restrictions. Very small or narrow areas can disappear during navigation baking. This simulation is unsuitable for real-world navigation.

## Runtime and storage

The default data root is `~/Library/Application Support/SherpAI/Gaming Simulation`. The launcher checks `profiles/downloaded/.installed`, then `profiles/full-city/.installed`, then the base folder. The private ZIP's **Install in SherpAI.command** publishes the first marker after verifying and copying the runtime. Restart the launcher after installation. Setting `SHERPAI_GAME_DATA` explicitly takes precedence. Point it at `profiles/full-city` under the base folder to restore the previous profile, or `profiles/photo-compact` for the reference district.

The game mounts the local pack and prioritizes the current cell, neighbours and a predicted cell. The outer ring uses distant meshes. At most three reads are pending. The loader attaches one scene per frame and removes obsolete scenes. Tree geometry is instanced with different distances for full meshes, reduced crowns and canopy cards. Colour and wear maps are mipmapped and GPU-compressed. Navigation follows nearby cells. The compact lane graph stays resident. The reader consumes one lane record at a time and preserves compatibility with the compact pilot JSON. A headless graph-only comparison measured about 119 MB peak Godot static allocation versus 361 MB with the prior loader. That metric excludes GPU allocations.

The private archive lives at `builds/Ann Arbor.zip`, with a matching SHA-256 file. The website requires a local signed-in session and a same-origin request. The download endpoint verifies the checksum before streaming from the open file. No gameplay scene, ZIP, model or city imagery is checked in. Keep the package private. Municipal reuse rights remain unresolved and some Godot textures retain local staging path metadata. See the bundled notices and [rights inventory](license-manifest.md).

## Reproduce in a fresh authoring profile

These commands are for rebuilding a map, never for starting a game. Run from `products/simulation/gaming-simulation` on the prepared Mac with the world Python environment and repository Node dependencies. Use a newly named profile. Keep the active profile unchanged. The character pass also uses Blender and five verified GLBs (8.12 MB total). Allow 5 GB of scratch space in addition to the existing engine, GIS archive and pilot. The optional raster fetch has a 168 MB combined file limit. The existing local cache avoids this download.

```sh
set -eu
D="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
P="$D/envs/world/bin/python"
G="$D/tools/Godot.app/Contents/MacOS/Godot"
S="$D/profiles/photo-compact/ann-arbor"
export SHERPAI_GAME_DATA="$(mktemp -d "$D/profiles/ann-arbor.XXXXXXXX")"
A="$SHERPAI_GAME_DATA/ann-arbor"
mkdir -p "$A/raw" "$A/native"
ln -s "$D/tools" "$SHERPAI_GAME_DATA/tools"
ln -s "$D/fixture-v1" "$SHERPAI_GAME_DATA/fixture-v1"
cp -cR "$D/gallery" "$SHERPAI_GAME_DATA/"
cp -cR "$S/native/staging" "$A/native/"
cp -cR "$S/credits" "$A/"
cp "$S"/{views,street-review,landmarks,route}.json "$A/"
cp ../a2-footprints/frontend/public/city-boundary.geojson "$A/raw/boundary.geojson"
if test -d "$D/profiles/full-city/ann-arbor/raw/city-rasters"; then
  cp -cR "$D/profiles/full-city/ann-arbor/raw/city-rasters" "$A/raw/"
else
  "$P" worldbuild/city_rasters.py --fetch
fi
"$P" worldbuild/city_rasters.py
"$P" worldbuild/city_sources.py --pilot "$S" --output "$A"
"$P" worldbuild/city_play.py --pilot "$S" --prepare
OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 "$P" worldbuild/city_mesh.py
"$P" worldbuild/masonry.py
"$P" worldbuild/city_landmarks.py --pilot "$S"
"$P" worldbuild/city_trees.py --pilot "$S"
"$P" tests/street_stations.py --pilot "$S"
"$P" tests/city_architecture.py
"$P" tests/city_tree_inventory.py
nav="$(cat "$A/city-build/roam-path.txt")"
offline_check() { /usr/bin/sandbox-exec -f tests/offline.sb "$@"; }
offline_check "$G" --headless --path native --script res://free_roam/bake.gd -- "$nav" "$A/city-build" --navigation-only
offline_check "$G" --path native --disable-render-loop --script res://ann_arbor/pack_city.gd -- "$S"
"$P" worldbuild/city_play.py --pilot "$S" --publish
# Reuse the verified character bake for geography-only comparisons.
people="$SHERPAI_GAME_DATA/people"
reference="$D/profiles/full-city/people"
if test -d "$reference/staged"; then
  mkdir -p "$people"
  cp -cR "$reference/src" "$reference/staged" "$people/"
  cp "$reference/sources.json" "$reference/rigs.json" "$people/"
else
  node scripts/people_sources.mjs --fetch
  offline_check /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python worldbuild/asset_library.py -- --people
  offline_check "$G" --headless --path native --script free_roam/bake_people.gd -- "$A/characters" "$people/staged"
fi
"$P" worldbuild/publish_people.py
offline_check "$G" --headless --path native --script ../tests/people_assets.gd
offline_check "$G" --headless --path native --fixed-fps 60 --script ../tests/people_visuals.gd
"$P" tests/city_coverage.py
offline_check "$G" --headless --path native --script ../tests/finish_pack.gd
offline_check "$G" --headless --path native --script ../tests/city_trees.gd
offline_check "$G" --path native res://ann_arbor/world.tscn -- --landmark-qa --street-review
# Use the same published pedestrian files as the baseline for this geography-only comparison.
# For a character-only update, use the separate comparison in people.md.
offline_check "$P" tests/compare_geography.py --full-city --godot "$G" "$D/profiles/full-city/ann-arbor" "$A"
for check in spawn network spatial quality; do
  offline_check "$G" --headless --path native --fixed-fps 60 --script "../tests/roam_$check.gd"
done
offline_check "$P" tests/offline.py
offline_check "$P" tests/offline.py --city
offline_check "$P" tests/offline.py --roam
offline_check "$G" --path native res://free_roam/game.tscn -- --quality-benchmark --graphics=auto
"$P" scripts/package_city.py --data "$SHERPAI_GAME_DATA" --output "$SHERPAI_GAME_DATA/builds/Ann Arbor" --zip
```

Baking instanced transforms uses Metal with the render loop disabled. The headless backend is appropriate for Recast and inspection. Keep packaging and acceptance separate from runtime. A fresh profile can be selected explicitly for QA before promoting any build.

## Initial full-city baseline on the personal M5 Pro

The results in this section describe the earlier release. See [street-detail verification](streets.md) for the current build.

All game processes used the macOS network-denial policy with loopback available. The 800 × 450 fly-through traversed 1,314 m, visited 91 distinct cells, peaked at 25 resident cells and recorded 87 contact probes with zero waiting frames. The 1920 × 1080 High reference drive travelled 299 m through three cells, logged 2,575 wheel-contact ticks, 68 traffic edge transitions, 16 pedestrian arrivals, 32,082 animation ticks and seven audio tracks. This is a functional reference at a different resolution from the maximized player window.

The headless road checks include South Main, Barton, Fuller, South State, Collingwood and a return downtown. The 80.52 m North Main crossing retained four wheel contacts in 137 samples around the boundary between the original district and the city extension. Its largest sampled vertical step was 1.1 mm. A full scene scan checked 6,407 texture resources and 920 paired fixtures. The accelerated headless Jolt check emitted a job-capacity warning under concurrent load and completed all assertions.

The local website build, 11 focused browser tests and four signed-in native journeys passed. The launch journeys used temporary profiles, exercised six process launches and observed native exits, recovery after a bad checksum, pause, reset and navigation between workspaces. The first measured sedan launch took 2.64 seconds from click to playable with an existing renderer cache. An anonymous request for the live archive returned HTTP 401.

### First launch and frame pacing

A fresh Metal installation exposed a 30-second timeout while streaming the initial surface. A diagnostic run recorded a first frame at 27.3 seconds, followed by a timeout at 32.5 seconds before the starting cell attached. Initial startup now has an 80-second budget inside the launcher's 90-second limit. In-game recovery retains the 30-second limit. A fresh package with the fix drew its first frame at 28.58 seconds, reached playable at 42.24 seconds and completed the drive. Startup diagnostics report the spawn key, stream progress and frame count on failure.

The final 30-second Cinematic benchmark drove 182.23 m at a maximized 3024 × 1898 viewport and excluded the first three seconds of driving. It recorded 1,620 application intervals, averaging 59.99 updates per second at a 60 FPS cap. Median, p95 and p99 were 16.66, 17.71 and 18.70 ms. Two intervals exceeded 33.33 ms. The longest was 39.45 ms. The controller went from 120% to 110%, 100% and 94% render scale. Peak residency was 25 cells. The 871 valid viewport GPU samples had a 14.02 ms median and 18.67 ms p95. Application pacing cannot establish that every update reached the display. The benchmark never forces draws.

The earlier 3024 × 1834 repeat reported 59.99 FPS and 1,621 GPU samples with a maximum 20.47 ms interval. Another run of the extracted package before the startup adjustment had a single 1,016.6 ms stall near 16 seconds. That stall did not repeat on the final drive. Its cause remains uncertain. None of these short runs guarantee a fixed frame rate in all traffic, weather or thermal conditions.

The baseline ZIP had SHA-256 `4b7123fb316c4905627e204d425496c8330dd6cccb0d1673055baf15139b6d88`. All 2,875 installed file checksums matched. Only the game script and checksum list changed from the extraction test. The signed Godot engine and verified PCK stayed byte-identical.
