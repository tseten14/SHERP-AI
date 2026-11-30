# Reality View illustrative assets

The building, foliage, pavement and lighting assets in this directory illustrate mapped features. Ann Arbor survey assets have their own source records in the capture directory. The HDR panorama supplies sky radiance and material reflections. Its lower landscape is excluded from the visible sky.

| Local asset | Published source | Preparation |
| --- | --- | --- |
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
| ground-cover.webp | Vegetation estimate from the [2022 USDA NAIP service](https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2022_CONUS/ImageServer). The near-infrared and red bands help distinguish green vegetation from paving. Where historical LiDAR shows a crown or roof, nearby ground-supported samples inform the estimate. Underlying materials can differ from the estimate, particularly under dense tree cover. |
| ann-arbor-relief.bin | A 192 × 192 bare-earth grid from [USGS 3DEP](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer), retrieved November 29, 2026, covering the broad Ann Arbor orthophoto. Heights are stored north-to-south as little-endian signed 16-bit decimetres. This outer landscape supplies visual context beyond the active simulation. |

Both federal crops use WGS84 longitude/latitude bounds of `[-83.767, 42.260, -83.721, 42.294]`. To reproduce the cover estimate, request a 3072 × 3072 unsigned-byte TIFF from the NAIP exportImage endpoint with bandIds=3,0,1 (near infrared, red, green), bboxSR=imageSR=4326, bilinear sampling and adjustAspectRatio=false. Run `python data-pipeline/ground-cover.py <tiff> <surface-cache.npz> <output.webp>` with the surface cache from the [LiDAR capture pipeline](https://github.com/tseten14/SHERP-AI/blob/main/docs/project-reality/capture-data.md). For relief, request the same bounds from the USGS exportImage endpoint with the None raster function, F32 pixel type, TIFF format, bilinear interpolation and a 192 × 192 grid. Round metres × 10 to encode the packaged grid.
