# Ann Arbor pedestrians

The full-city build makes 16 outfits from five shared [Tevy models](license-manifest.md). The player can encounter people in outdoor gear, hoodies, a high-visibility vest and cycling kit. The clothing, facial features, height and accessories are synthetic. Faces repeat. This is a fixed population for the local game.

Blender checks the 55-joint skins. Godot corrects the jaw and trouser weights, relaxes the upper body and fingers, fits the eyewear and knit caps, then generates three or four lighter meshes per source. Close geometry ranges from 27,997 to 28,000 triangles. Each shared material source includes a mipmapped 2,048 px colour map, a compressed 1,024 px normal map and a 512 px roughness map. Clothing masks use bind-pose measurements so colours and folds follow the joints. The game shares geometry and textures across the pool and sets the outfit material once at spawn.

The visual rig follows the pavement under the navigation body. A short static-world ray estimates the local grade and the lower heel or toe supplies a near-field correction. A single height adjustment cannot plant two feet independently on an uneven curb. The measured 1.30 m stride scales with the rig. Poses run at 60, 30 and 15 Hz with increasing distance and stop beyond 100 m. Blending and early turns keep the collision capsule, lane reservations and route random sequence independent of appearance.

## Rebuild just the people

Run from `products/simulation/gaming-simulation` on the prepared Mac. Use an independent scratch profile with no installed marker. The source command reuses local GLBs by default. With `--fetch` it can download missing pinned files once, about 8.12 MB in total. Allow about 200 MB for the character bake and several GB for the city clone, package and extraction check. No ML weights are needed.

```sh
set -eu
D="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
P="$D/envs/world/bin/python"
G="$D/tools/Godot.app/Contents/MacOS/Godot"
prior="$D/profiles/full-city"
export SHERPAI_GAME_DATA="$(mktemp -d "$D/profiles/people.XXXXXXXX")"
A="$SHERPAI_GAME_DATA/ann-arbor"
H="$SHERPAI_GAME_DATA/people"
cp -cR "$prior/ann-arbor" "$prior/gallery" "$SHERPAI_GAME_DATA/"
ln -s "$D/tools" "$SHERPAI_GAME_DATA/tools"
ln -s "$D/fixture-v1" "$SHERPAI_GAME_DATA/fixture-v1"
mkdir -p "$H"
if test -d "$prior/people/src"; then cp -cR "$prior/people/src" "$H/"; fi
node scripts/people_sources.mjs --fetch
offline_check() { /usr/bin/sandbox-exec -f tests/offline.sb "$@"; }
offline_check /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python worldbuild/asset_library.py -- --people
offline_check "$G" --headless --path native --script free_roam/bake_people.gd -- "$A/characters" "$H/staged"
"$P" worldbuild/publish_people.py
"$P" worldbuild/publish_people.py --verify-against "$prior/ann-arbor"
"$P" tests/city_coverage.py
for check in people_assets people_visuals roam_spawn; do
  offline_check "$G" --headless --fixed-fps 60 --path native --script "../tests/$check.gd"
done
offline_check "$G" --path native --script ../tests/people_review.gd -- "$H/after"
offline_check "$G" --fixed-fps 60 --path native --script ../tests/people_street.gd -- "$H/curb"
offline_check "$P" tests/offline.py
offline_check "$P" tests/offline.py --city
offline_check "$P" tests/offline.py --roam
```

The publisher keeps the existing three scene paths and stores the cyclist and worker as nested packed scenes. Older district builds still load their original three characters. The character-only comparison expects exactly those three hashes to change. It compares the two complete catalogs, city pack, geographic sidecars and vehicle credits. The strict geography-only comparison in [full-city.md](full-city.md) expects identical gameplay hashes and reuses the installed character scenes.

Use `people_review.gd` for matched portraits, poses and roster captures. The street test stops the game after ordinary pedestrian movement and moves only the camera for close inspection. Keep these images and the cooked assets under the private profile. Follow the [full-city package procedure](full-city.md) and confirm the extracted game launches offline before changing the installed marker.

## Local verification on the M5 Pro

The staged and installed catalogs matched the prior city pack, navigation and traffic assets. Only three of the 2,751 gameplay digests changed. Both installed game paths passed the five-mesh, 16-outfit check. The extracted ZIP contained 2,879 checksummed files. The ZIP measured 749,147,370 bytes with SHA-256 `f940012c99dd8051073c0c88aa09024204683e27ce3f840d73e194d45828bf55`.

The tests blocked external network access while retaining localhost. The track covered 86.31 m with audio. The city fly-through traversed 1,314 m across 91 distinct cells with no waiting frames. The final 43-second High drive at 1920 × 1080 traversed 299 m, with 54 pedestrian paths, 15 arrivals, 33,884 animation updates, 68 traffic edge transitions and seven audio tracks. The stance test measured a maximum 0.102 mm of longitudinal slip over its sampled 0.2-second intervals. This tests mid-stride, excluding turns, curbs and stops.

The separate 30-second extracted game benchmark used Metal and Cinematic in a 3024 × 1834 viewport with a 60 FPS cap. It reached playable in 48.05 s. After the three-second warm-up, 1,621 samples averaged 59.98 FPS. Application frame intervals were 16.672 ms at the median, 17.455 ms at p95 and 21.383 ms at worst. Viewport GPU times were 14.839 ms at the median and 16.500 ms at p95. The render scale moved from 120% to 94% and peak residency was 25 cells. This covers the 182 m test route on one Mac. Timing varies with the view, renderer cache and system load.

The private profile retains `people/before`, `people/after`, `people/curb` and the run logs. The preceding profile and standalone files are under `profiles/pre-people-1a977da` and `builds/pre-people-1a977da` respectively. To replay the prior build independently, open the command inside its saved Ann Arbor folder.
