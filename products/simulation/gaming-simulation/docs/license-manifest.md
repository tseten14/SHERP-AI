# Ann Arbor asset and license manifest

**Scope.** This inventory covers the local Gaming Simulation pilot and launcher artwork as audited on 15 December 2026. The approved target is one personal Mac. Game data stays under `SHERPAI_GAME_DATA`, normally `~/Library/Application Support/SherpAI/Gaming Simulation`. Paths beginning with `ann-arbor/` below are relative to this data root. The source tree carries build instructions and small presentation assets. Source imagery, game-ready packs, model checkpoints and local test recordings require separate handling.

**Release decision.** Keep the prepared city local. The municipal tree records lack an established redistribution grant for this export. The utility cabinet incorporates a model output with geographic restrictions. A public build would require resolving or replacing both, preserving the photographic share-alike terms and reviewing attribution on exported captures. A code release by itself grants no rights to distribute the local data directory.

## Map and image credits

| Source and work | License and treatment | Origin and evidence |
| --- | --- | --- |
| © OpenStreetMap contributors. Streets, building footprints, POIs, restrictions, sidewalks, crossing locations, land use and tenant names | Open Database License 1.0. Keep attribution and a license link with published maps and rendered views. Retain ODbL obligations for derivative databases, including an appropriate offer of the derivative data or changes when required. Preserve source IDs and revisions separately from the city art. | `ann-arbor/raw/osm.xml`, `inventory.json` and `credits/sources.json`. [OSM copyright](https://www.openstreetmap.org/copyright) · [Games and simulations guidance](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines#Computer_games_and_simulations) · [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) |
| City of Ann Arbor street tree inventory | Publicly accessible municipal point data. The source record for this extract carries no confirmed license permitting onward distribution. Keep it local until that grant is established or replace it with independent placements. Tree geometry has a separate CC0 source. | 2,878 municipal points in the source inventory, 2,643 placed trees after preparation. [City catalog](https://data.a2gov.org/city-of-ann-arbor/street-trees) · [Staged sources](../worldbuild/sources.json) |
| USGS 3D Elevation Program and Washtenaw County lidar | US public-domain elevation products. Credit USGS. Bare-earth samples are projected and resampled. Qualifying 2016 laser measurements supplement roof heights. Estimated heights and newer structures can differ. | [3DEP elevation](https://data.usgs.gov/datacatalog/data/USGS%3A77ae0551-c61e-4979-aedd-d797abdcde0e) · [Lidar collection](https://data.usgs.gov/datacatalog/data/USGS%3Ab7e353d2-325f-4fc6-8d95-01254705638a) · [Survey](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019/ept.json) |
| USDA NAIP aerial imagery, Michigan scenes dated 2 and 3 October 2024 | Federal public-domain imagery. Credit USDA Farm Production and Conservation, Geospatial Enterprise Operations. The raster supplies ground and roof colors. The imagery records retain acquisition dates, sampling, extent, reprojection and file checksums. | `ann-arbor/credits/NAIP_2024.txt`. [USDA catalog](https://catalog.data.gov/dataset/national-agriculture-imagery-program-naip-imagery) · [Scene record](../../../../apps/web/public/realworld/NAIP_2024.txt) |
| Angell Hall and Burton Memorial Tower photographs by w_lemay | CC BY-SA 2.0 Generic. SherpAI cropped and rectified architectural surfaces, masked dark carillon openings and packed the images into an atlas. Preserve credit, changes, source links, license and share-alike treatment for the adapted photographic material in the atlas and rendered views. | Full titles and URLs are in `ann-arbor/credits/campus-facades-license.txt`. [Angell Hall](https://commons.wikimedia.org/wiki/File:Angell_Hall,_University_of_Michigan,_State_Street,_Ann_Arbor,_MI_-_54381374389.jpg) · [Burton Memorial Tower](https://commons.wikimedia.org/wiki/File:Burton_Memorial_Tower,_Ingalls_Mall,_University_of_Michigan,_University_Avenue,_Ann_Arbor,_MI_-_54381368569.jpg) · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |

The native credits appear with F1 in Free Roam or C in the fly-through. Keep the detailed source notices beside the installed game. Captures of the real city retain their underlying source obligations. The original launcher concept images depict an imagined driving experience. Identify them separately from native gameplay. The city images `ann-arbor.webp`, `free-roam-drive.webp` and `free-roam-cabin.webp` belong in `$SHERPAI_GAME_DATA/gallery/`. Serve them only through the authenticated localhost launcher. Exclude those files from Git, static web folders and hosted previews. A future public gallery must use images cleared for that audience.

## Asset inputs and outputs

| Group | Origin, rights and adaptation | Evidence |
| --- | --- | --- |
| Trees, HDR illumination, ground and masonry | Poly Haven publishes its downloadable assets under CC0 1.0. The city uses Rico Cilliers's Tree Small 02 with simplified crowns and baked views, Asphalt 04, Red Bricks 04, Brick Floor 02, Grass Ground and Kloofendal 48d Partly Cloudy. Kiara 1 Dawn belongs to the development material test. | [Poly Haven asset license](https://polyhaven.com/license) · [1K fixtures](../assets.json) · [Tree inputs](../worldbuild/tree-files.json) · [Surface sources](../../../../apps/web/public/realworld/REALITY_ASSETS.md) |
| Sedan, SUV, pickup and parked vehicles | Tevy v1 CC0 1.0. Family Sedan LOD1 for the articulated player model. Mid-Size SUV and Crew-Cab Pickup LOD2, plus Family Sedan and Five-Door Hatchback LOD2 for parked variants. Blender supplied the detailed sedan finish and metadata. Simplified model pairs preserve wheel pivots. | [Sedan](https://tevy.dev/models/family-sedan) · [SUV](https://tevy.dev/models/suv) · [Pickup](https://tevy.dev/models/pickup-truck) · [Hatchback](https://tevy.dev/models/hatchback) · [Model hashes](../../../../apps/web/public/realworld/mobility/sources.json) |
| Humans, rigs and animations | Tevy v1 CC0 1.0. The pilot retains three LOD1 models. The full city uses five LOD0 sources with 55 skin joints, tailored weights, adjusted walks and idle clips, original eyewear and knitted caps. Source hashes and rig checks are in `people/sources.json` and `people/rigs.json`. | [Casual Walker](https://tevy.dev/models/casual-walker) · [Hiker](https://tevy.dev/models/hiker) · [Dog Walker](https://tevy.dev/models/dog-walker) · [Cyclist](https://tevy.dev/models/cyclist) · [Road Worker](https://tevy.dev/models/road-worker) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Benches, lights, bins, cockpit, building geometry and procedural materials | SherpAI-authored Blender street furniture, native cabin geometry and seven Material Maker graphs. Where mapped data, third-party meshes or texture inputs contributed, their source terms still apply. Concrete grain and painted crossings are among the prepared surfaces. | [Street studio](../../../../apps/web/public/realworld/studio/manifest.json) · [Cockpit](../native/free_roam/interior.gd) · [Material recipes](../worldbuild/materials.py) · [Surface preparation](../worldbuild/build.py) |
| Audio and particles | SherpAI synthesized seven local PCM WAV tracks for engine, wind, tire, horn, shift, impact and rain. The engine also uses those local assets for nearby traffic. Procedural emitters provide the original effects. The separate Effekseer sample stays outside the game. | [Waveform generation](../worldbuild/free_roam.py) · [Mixer](../native/free_roam/sound.gd) · [Particles](../native/free_roam/effects.gd) |
| Launcher, window interiors and six façade tiles | The project records identify the concept images and raster tiles as original generated illustrations. They do not establish surveyed appearance, trademark permissions or third-party reuse rights. Preserve the source record for any intended distribution. Native screenshot derivatives need the map and asset review described above. | [Window atlas](../../../../apps/web/public/realworld/REALITY_ASSETS.md) · [Street artwork staging](../worldbuild/stage_street_art.py) · [Launcher inventory](../README.md) |
| User-provided references | The supplied inspiration screenshots informed presentation goals. The local game uses the documented GIS, authored models and prepared materials. The reference screenshots carry no assumed redistribution grant. | [Art pass and data sources](ann-arbor.md) |

## AI checkpoints and generated geometry

* **Hunyuan3D Mini Shape.** Tencent Hunyuan 3D 2.0 Community License, checkpoint revision `f90a0f7d`. The cabinet pipeline used an original Blender reference, offline MPS shape generation and Blender cleanup. The license treats output separately from model derivatives, but §5(c) restricts display, distribution and other use of output outside the permitted territory. The EU, UK and South Korea are excluded. Section 5(b) restricts model training with outputs. Keep the generated cabinet and captures containing it local to the approved US installation. A worldwide release would require a different grant or an independently authored replacement, a rebuilt pack and recaptured affected media. [Pinned terms](https://huggingface.co/tencent/Hunyuan3D-2mini/blob/f90a0f7df7d5e6f71109cf333f6a95a0ae3194a6/LICENSE) · [Reference scene](../worldbuild/cabinet.py) · [Retopology and export](../worldbuild/asset_library.py)
* **MapAnything.** The tested Apache-2.0 checkpoint produced a local synthetic vehicle reconstruction. It stays outside the city pack. Preserve the applicable license and notices with any redistribution of covered software or weights. [Checkpoint](https://huggingface.co/facebook/map-anything-apache) · [Model identity and checksums](model-assets.json)
* **UniRig.** Its MIT code and model metadata were evaluated for compatibility. No weights were downloaded. Prepared characters use the existing Tevy rigs. [Source](https://github.com/VAST-AI-Research/UniRig) · [Checkpoint catalog](https://huggingface.co/VAST-AI/UniRig)

## Software and notices

* **Distributed separately on the Mac.** Godot 4.8 uses the MIT license. A packaged binary must carry its copyright and permission notice plus applicable third-party notices. The installed build reports MIT/Expat for Jolt Physics, FastNoise Lite and meshoptimizer, and zlib for Recast. Retain the notices for the exact runtime build and mark altered sources as required. [Godot license](https://godotengine.org/license/) · [Build-specific notices](https://github.com/godotengine/godot/blob/6b1d9928daae3867beddb1110a99468b4b09cf34/COPYRIGHT.txt)
* **Copyleft authoring software.** Blender and the GPL-3.0 Blender MCP add-on operate as separate local tools. Their code licenses apply when conveying those programs. The prepared artwork carries the rights of its inputs. [Blender licensing](https://docs.blender.org/manual/en/4.5/getting_started/about/license.html) · [Add-on license](https://github.com/ahujasid/mcp-for-blender/blob/main/LICENSE)
* **Development dependencies.** glTF Transform 4.5.1 and meshoptimizer 1.3.0 use MIT. Sharp 0.35.6 and Playwright 1.65.1 use Apache-2.0. Python GIS, model environments and optional renderer probes stay in authoring or test environments. A redistributed toolchain would need its own dependency and notice review. [Node lockfile](../package-lock.json) · [GIS dependencies](../worldbuild/requirements.txt) · [All 15 requested tools](tool-matrix.md)

## Evidence and repeat checks

The reviewed pack was `city-70ebe794a90fa0c0b08d77b1f27d9d55e4e5453429920ce5f649b75d19b1e01d.pck`. Its 45,259,328 bytes matched the SHA-256 in its filename. The staged inventory matched all 32 repository inputs, seven local artwork files including the review sheet, and the raw OSM extract. Twelve tree resources and four Poly Haven fixture files matched their publisher checksums. These checks detect changed inputs. Rights still depend on the source records.

Run this read-only check from `products/simulation/gaming-simulation` with Python 3 after preparing the local data. Regenerate the source inventory during the full world bake when changing inputs. Review changes against the publisher records before accepting new hashes. [Inventory generator](../worldbuild/provenance.py)

```sh
python3 - <<'PY'
import hashlib, json, os
from pathlib import Path

root = Path(os.environ.get("SHERPAI_GAME_DATA", Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"))
city = root / "ann-arbor"
records = json.loads((city / "credits/sources.json").read_text())
catalog = json.loads((city / "world.json").read_text())
gameplay = json.loads((city / "free-roam.json").read_text())
assert catalog["cityPack"] == gameplay["cityPack"]
pack = city / "native" / catalog["cityPack"]
assert pack.name == "city-" + hashlib.sha256(pack.read_bytes()).hexdigest() + ".pck"
for folder, hashes in [
    (Path("../.."), records["staged_input_sha256"]),
    (city, records["local_street_art_sha256"]),
    (city, {"raw/osm.xml": records["raw_osm_sha256"]}),
]:
    for name, expected in hashes.items():
        assert hashlib.sha256((folder / name).read_bytes()).hexdigest() == expected, name
for name, entry in records["tree_source_files"].items():
    file = city / "art/street-pass/tree-source" / name
    assert file.stat().st_size == entry["size"]
    assert hashlib.md5(file.read_bytes()).hexdigest() == entry["md5"], name
for entry in json.loads(Path("assets.json").read_text())["files"].values():
    file = root / "art/phase1/material" / entry["url"].split("/")[-1]
    assert file.stat().st_size == entry["size"]
    assert hashlib.md5(file.read_bytes()).hexdigest() == entry["md5"], file.name
print("Published pack and recorded source checksums match")
PY
```
