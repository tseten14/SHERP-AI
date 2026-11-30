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
