// Run with a directory of USDA ImageServer GeoTIFFs. See NAIP_2024.txt for exports.
// GDAL checks registration before sharp converts the rasters for offline WebGL.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const directory = process.argv[2];
if (!directory)
  throw Error("Expected directory containing broad.tif, core.tif and nir.tif");
const assets = fileURLToPath(
  new URL("../apps/web/public/realworld/", import.meta.url),
);
const broad = [-83.767, 42.26, -83.721, 42.294];
const core = [-83.753, 42.272, -83.733, 42.285];
function raster(file, [west, south, east, north], height) {
  const path = join(directory, file);
  const info = JSON.parse(execFileSync("gdalinfo", ["-json", path]));
  const transform = [
    west,
    (east - west) / 3072,
    0,
    north,
    0,
    (south - north) / height,
  ];
  if (
    info.stac["proj:epsg"] !== 4326 ||
    info.size[0] !== 3072 ||
    info.size[1] !== height ||
    info.bands.length !== 3 ||
    info.bands.some((band) => band.type !== "Byte") ||
    transform.some((n, i) => Math.abs(info.geoTransform[i] - n) > 1e-10)
  )
    throw Error("Unexpected NAIP registration or format in " + file);
  return sharp(path);
}
const overview = raster("broad.tif", broad, 3072);
const detail = raster("core.tif", core, 2688);
const infrared = raster("nir.tif", broad, 3072);
const size = 2048;
const samples = (image) =>
  image.resize(size, size, { kernel: "linear" }).raw().toBuffer();
const rgb = await samples(overview.clone());
const nrg = await samples(infrared);
const prior = await sharp(join(assets, "ground-cover.webp"))
  .extractChannel(0)
  .raw()
  .toBuffer();
if (prior.length !== size * size)
  throw Error("Unexpected historical cover size");
const cover = Buffer.alloc(prior.length);
const clamp = (x) => Math.max(0, Math.min(1, x));
for (let i = 0; i < cover.length; i++) {
  const [nir, red, green] = [nrg[i * 3], nrg[i * 3 + 1], nrg[i * 3 + 2]];
  if (red !== rgb[i * 3] || green !== rgb[i * 3 + 1])
    throw Error("NIR export does not match the RGB mosaic");
  const ndvi = (nir - red) / Math.max(1, nir + red);
  const vegetation = clamp((ndvi - 0.065) / 0.2);
  // Deep shadows and high crowns obscure the ground. Retain some of the
  // earlier LiDAR-informed estimate only where the surface is uncertain.
  const weight =
    0.55 * Math.max(clamp((84 - green) / 42), clamp((ndvi - 0.36) / 0.18));
  const plant = vegetation + weight * (prior[i] / 255 - vegetation);
  cover[i] = Math.round((255 * Math.round(plant * 31)) / 31);
}
await overview
  .webp({ quality: 82, effort: 6 })
  .toFile(join(assets, "ann-arbor-naip-2024.webp"));
await detail
  .webp({ quality: 93, effort: 6 })
  .toFile(join(assets, "capture/naip-2024.webp"));
await sharp(cover, { raw: { width: size, height: size, channels: 1 } })
  .webp({ lossless: true, effort: 6 })
  .toFile(join(assets, "ground-cover-2024.webp"));
