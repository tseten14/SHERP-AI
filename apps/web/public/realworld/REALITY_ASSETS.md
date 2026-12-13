# Reality View illustrative assets

The building, foliage, pavement and lighting assets in this directory illustrate mapped features. Ann Arbor survey assets have their own source records in the capture directory. The HDR panorama supplies sky radiance and material reflections. Its lower landscape is excluded from the visible sky.

The Thompson Street materials are original 384 × 384 masonry albedo tiles baked in [SherpAI's Higgsfield 3D Jutsu project](https://higgsfield.ai/3d-jutsu/e0975d2e-b241-4f14-9a1f-ed2cacc1e8e2) and extracted offline with `apps/web/scripts/thompson-materials.mjs`. The light stone courses for Munger are a visual interpretation informed by the [University of Michigan building references](https://umaec.umich.edu/projects/completed-projects/munger-graduate-residencies/design/). The materials contain no copied facade photography. The affected building uses the existing OSM footprint and height. The textures carry no coordinates or surveyed dimensions.

| Local asset | Published source | Preparation |
| --- | --- | --- |
| window-interiors.webp | Original AI-generated illustration, December 13, 2026 | A 1254 × 1254 WebP atlas with four rows of residential, office, reflective and shop window details. |
| campus-reflection.webp | Original AI-generated illustration, December 13, 2026 | A 1254 × 1254 WebP atlas combining a campus panorama with a parking deck interior. Both images depict fictional surroundings. |
| deciduous-slices.webp | [Tree Small 02, Rico Cilliers](https://polyhaven.com/a/tree_small_02) | Six parallel orthographic depth slices and a distant view for each principal axis. The 95,102,324-byte original vertex buffer is only used at bake time. The shipped atlas is 280,792 bytes. |
| daylight.hdr | [Kloofendal 48d Partly Cloudy](https://polyhaven.com/a/kloofendal_48d_partly_cloudy) | Original 1K equirectangular RGBE HDR image. A generic daylight probe for PBR materials. |
| reality-brick.webp | [Red Bricks 04](https://polyhaven.com/a/red_bricks_04) | 1K diffuse image, reduced to 768 pixels and encoded as WebP. |
| reality-stone.webp | [Sandstone Brick Wall 01](https://polyhaven.com/a/sandstone_brick_wall_01) | 1K diffuse image, reduced to 768 pixels and encoded as WebP. |
| reality-concrete.webp | [Concrete Pavement](https://polyhaven.com/a/concrete_pavement) | 1K diffuse image, reduced to 768 pixels and encoded as WebP. |
| asphalt-rough.webp | [Asphalt 04](https://polyhaven.com/a/asphalt_04) | 1K roughness image, reduced to 768 pixels and encoded as WebP. |
| ground-grain.webp | [Grass Ground](https://polyhaven.com/a/grass_ground) | Grayscale luminance derived from the diffuse image, reduced to 512 pixels. |

Poly Haven publishes these models, HDRIs and material maps under [CC0](https://polyhaven.com/license). Street-level capture of specific Ann Arbor facades is unavailable in this implementation. Glazing, blinds and lighting, frontage dimensions and relief, small-house roof estimates, pavement wear, wind and generic tree appearance are illustrative. A city inventory may identify a tree species, but the generic leafy model has no botanical match to individual records.

## Reproduce the tree texture

Download the 1K GLTF source and its listed external buffers and images from the [asset file manifest](https://api.polyhaven.com/files/tree_small_02). Save the GLTF as `tree.gltf` and retain its external resource paths. Save the 1K PNG under `leaves_alpha` as `leaves-alpha.png` beside the GLTF. In the repository root, run the following with local paths.

```sh
node apps/web/scripts/bake-tree-atlas.mjs /path/to/tree-source /path/to/deciduous-slices.webp
```

The baker serves the input directory on loopback, renders the isolated model with headless Chromium, and writes the compressed atlas. The bake used ANGLE Metal on macOS. The running simulation requests only the atlas.

## Ground rendering

Mapped pedestrian areas, sidewalks and lawns supply the boundaries. A brick tag determines the plaza material. Brick colors, joint placement, lane wear and fine surface textures are illustrative. The distant ground uses the geographically registered aerial photograph. Within the active area, draping and movement still share the simulator's terrain grid.

| Local asset | Source and preparation |
| --- | --- |
| brick-pavers.webp and brick-pavers-normal.webp | [Brick Floor 02](https://polyhaven.com/a/brick_floor_02), distributed by Poly Haven under [CC0](https://polyhaven.com/license). Diffuse color at 1024 px and OpenGL normal at 768 px. The 1.87 m physical tile size comes from the source asset. |
| ground-detail.webp | CC0 photographic detail from [Grass Ground](https://polyhaven.com/a/grass_ground), [Concrete Pavement](https://polyhaven.com/a/concrete_pavement) and [Asphalt 04](https://polyhaven.com/a/asphalt_04). The RGB channels store the three luminance fields independently, normalized between their 3rd and 97th percentiles. |
| ann-arbor-naip-2024.webp, capture/naip-2024.webp and ground-cover-2024.webp | Driving uses [October 2024 USDA NAIP](NAIP_2024.txt) for overview and detail imagery and an infrared-based vegetation estimate. In deep shade or dense vegetation the estimate retains some of the older ground mask below. |
| ground-cover.webp | Historical vegetation estimate from the [2022 USDA NAIP service](https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2022_CONUS/ImageServer). The near-infrared and red bands help distinguish green vegetation from paving. Where historical LiDAR shows a crown or roof, nearby ground-supported samples inform the estimate. Underlying materials can differ from the estimate, particularly under dense tree cover. |
| ann-arbor-relief.bin | A 192 × 192 bare-earth grid from [USGS 3DEP](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer), retrieved November 29, 2026, covering the broad Ann Arbor orthophoto. Heights are stored north-to-south as little-endian signed 16-bit decimetres. This outer landscape supplies visual context beyond the active simulation. |

The broad aerial crops and relief grid use WGS84 longitude/latitude bounds of `[-83.767, 42.260, -83.721, 42.294]`. To reproduce the historical cover estimate, request a 3072 × 3072 unsigned-byte TIFF from the NAIP exportImage endpoint with bandIds=3,0,1 (near infrared, red, green), bboxSR=imageSR=4326, bilinear sampling and adjustAspectRatio=false. Run `python data-pipeline/ground-cover.py <tiff> <surface-cache.npz> <output.webp>` with the surface cache from the [LiDAR capture pipeline](https://github.com/tseten14/SHERP-AI/blob/main/docs/project-reality/capture-data.md). For relief, request the same bounds from the USGS exportImage endpoint with the None raster function, F32 pixel type, TIFF format, bilinear interpolation and a 192 × 192 grid. Round metres × 10 to encode the packaged grid.

## Reality+ geographic packages

The skyline package contains render-only shells derived from the bundled © OpenStreetMap contributors database under ODbL 1.0. Each shell retains its source ID, declared height basis and complete courtyard topology. The package manifest pins the input archive by SHA-256. [Skyline manifest](skyline-v1/manifest.json) · [OSM attribution](https://www.openstreetmap.org/copyright) · [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/)

The USGS 3DEP elevation export was acquired on November 29, 2026. The 1,024 by 1,024 grid covers central Ann Arbor with approximately 3.7 m export spacing. The native survey resolution and epoch can vary across the USGS mosaic. Signed 16-bit decimetres encode elevation, with at most 0.05 m rounding error relative to the downloaded raster. The Washtenaw laser returns used for three bridge profiles date to 2016. Deck samples use LAS class 17, with class 2 at supported abutments and for local terrain registration. The outer deck band is based on the distribution of class 17 returns. Approach transitions, slab thickness and surface finishes are illustrative. [Terrain metadata and request parameters](elevation-v1/manifest.json) · [USGS survey](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019/ept.json)

The campus façade atlas retains the authorship and share-alike terms of the source photographs. The mobility manifest records dimensions, triangles, materials, texture dimensions and available joints or clips for each street actor. [Photograph credits](capture/campus-facades-license.txt) · [Mobility asset manifest](mobility/asset-manifest.json)
