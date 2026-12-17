# Training a relative thermal image model

[Benchmark and visual comparison](spatial-benchmark.md) · [Existing notebook workflow](thermalgen_end_to_end.md)

The input is one visible RGB exposure. The output is an **estimate of relative brightness in an 8-bit thermal camera rendering**. Exposure, automatic gain, palette, emissivity, reflections, recent weather, shading and material properties all affect the mapping. An identical visible surface can have different long-wave infrared (LWIR) brightness at different times. No output is a measurement in degrees, an estimate of 2 m air temperature, a calibrated land surface temperature (LST), a safety warning or a future forecast.

## Baseline audit

The March notebook manifests list 418 pairs and recycle all 418 RGB identifiers for test. The original local UMich × AWS competition folders have 418 visible frames and 469 thermal frames. The 51 unmatched targets add no pairs. Paired EXIF indicates a single Ann Arbor corridor, roughly 42.2811–42.2817° N and 83.7435–83.7501° W, photographed on August 4, 2024 around 14:00 camera time. The input JPEGs are 4000 × 3000, while the DJI M3T IronRed previews are 640 × 512. Their thermal targets were converted to grayscale. Source rights for those private files were not established for redistribution. Keep the imagery and checkpoints local.

The prepared CSV uses illustrative metadata. Its August 15 timestamp, coordinate bins, constant humidity and radiation are unsuitable for environmental inference or establishing spatial independence. Training and test preprocessing in the notebook pads the images separately and may include black margins in scores. Sensor field of view also differs. The notebook's three folds have 137, 143 and 138 manifest entries before the training cap. The original local summary lists PSNR 10.53–11.09 dB, SSIM 0.259–0.268 and LPIPS 0.602–0.653 for the base folds. Those results have different preprocessing and cannot establish performance on unseen locations. Composite scores near machine zero are poor selection criteria.

At the audited commit the default installation has no exported SiT directory or active summary. Discovery selects `fold_0_best_ft.pt` and `refiner_fold_0.pt`. The other local files are base folds 0–4 and fine-tunes 1–3, including smaller, earlier variants. No original checkpoint is overwritten. The selected model is a four-level convolutional U-Net with attention and feature-wise conditioning. It accepts 15 standardized metadata features plus a 128-element embedding via two MLPs. The API defaults to zero conditioning. A residual CNN applies a small correction. The checkpoint records 192 px training, the first 160 rows before fold filtering, batch 4, 3 folds, 15 epochs plus up to 15 fine-tuning epochs, learning rate 0.00005, weight decay 0.00001 and a five-epoch refiner. The selected fine-tune records epoch 6. The loss configuration combines Charbonnier, structural, gradient and image statistics terms. The effective optimization sample count cannot be recovered from weights alone.

Serving letterboxes to 256 square, removes padding and enlarges the prediction back to upload dimensions. That discards small structures before inference. The baseline color view stretches percentiles, so use its raw intensity PNG for comparisons. The repository also supports a hub diffusion model. The study evaluates the installed fold runtime, without claiming to have benchmarked that separate fallback.

## Data selection

| Source | Decision |
| --- | --- |
| [SegFly release](https://huggingface.co/datasets/markus-42/SegFly) and [registration method](https://arxiv.org/html/2603.17920v1) | 15,007 paired views in four scenes, from the same camera family. Use the author's aligned RGB field and corresponding WhiteHot JPEG at 640 × 512. Restrict to noncommercial research under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). |
| [3D-Net](https://zenodo.org/records/20596728) and [NII-CU](https://www.nii-cu-multispectral.org/) | Oblique traffic video in Ampass and a sports field in Chiba. High overlap and different sensors and viewpoints. Excluded. |
| [USGS Landsat 8/9](https://www.usgs.gov/faqs/what-are-band-designations-landsat-satellites), [EarthExplorer](https://earthexplorer.usgs.gov/) | Native 100 m TIRS samples are much coarser than drone frames. LST retrievals require radiometric, atmosphere, cloud and emissivity controls. Resampling to a 30 m grid does not recover detail. |
| [ECOSTRESS](https://cmr.earthdata.nasa.gov/search/site/collections/directory/LPCLOUD/gov.nasa.eosdis), [MODIS](https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MOD11A1), [VIIRS](https://developers.google.com/earth-engine/datasets/catalog/NASA_VIIRS_002_VNP21A1D) | The 70 m ECOSTRESS and daily 1 km MODIS and VIIRS products measure surface temperature and emissivity at other times and spatial scales. Unsuitable as drone pixel targets. |
| [NOAA archives](https://www.ncei.noaa.gov/cdo-web/), [Heat Watch](https://prod-01-alb-toolkit-climate.woc.noaa.gov/tool/heat-watch-campaigns), [CalEPA](https://calepa.ca.gov/urban-heat-island-interactive-maps/), [ERA5-Land](https://cds.climate.copernicus.eu/datasets/reanalysis-era5-land) | Station, campaign and modeled air temperatures might help a separate georeferenced heat study. They cannot supply camera intensities. |
| [Sentinel-2](https://developers.google.com/earth-engine/datasets/catalog/COPERNICUS_S2_SR_HARMONIZED), [NLCD](https://www.usgs.gov/centers/eros/science/annual-nlcd-land-cover-classification), [OSM](https://www.openstreetmap.org/copyright), [3DEP](https://www.usgs.gov/faqs/what-types-elevation-datasets-available-what-formats-do-they-come-and-where-can-i-download) | Reflectance, land cover, building geometry and terrain are potential context for orthorectified inputs. No trustworthy transform, date or equivalent layers exist for arbitrary uploads. OSM also carries ODbL obligations. |

Only SegFly supplies training labels. Satellite cloud masks and reprojection would be inappropriate here. These are camera images with perspective, without an affine Earth grid. SegFly registers time-synchronized views, and its camera GPS is an audit field only. The ingester selects paired rows, checks resolution, sensor, palette, position and timestamp, decodes the full images and rejects malformed, flat, heavily clipped and repeated frames. Pixel values of zero may be valid black. No blanket zero mask or imputed weather is used. Residual registration, occlusion and gain errors remain possible. Pseudo-semantic masks are used only for error summaries. Keep unrecognized classes out of named categories.

For the optional local transfer audit, timestamps must agree within a second and camera positions within approximately one metre. On frames 57–86, a fixed crop was fitted by maximizing correlation of log Sobel magnitudes on downsampled images. At RGB size 320 × 240 its centre is (158.394, 123.179) and scale is 0.6383 RGB px per thermal px at 320 × 256. The fit frames are excluded. This approximate crop cannot compensate for parallax or different gain curves. It is never applied to general uploads.

## Reproduce

Use Python 3.11, the backend requirements and the extra study requirements. The measured machine had 24 GB unified memory and Apple M5 Pro. Allow about 25 GB free disk space for the sampled Parquet files, memory-mapped arrays and crops. Do not put the cache in a tracked directory. The SHA-256 checks use the pinned Hugging Face revision's LFS catalog. The manifest joins each accepted row to a shard, index, filename, scene, altitude, camera clock, GPS, palette and decoded hashes. The neighboring shard JSON records source digests and rejects. Change the cache version when changing transforms or the pinned source, and use a new cache root for a new dataset.

From `products/climate/thermalpredict-ai` with its virtual environment activated, run the following for authorized noncommercial use.

```sh
python -m pip install -r backend/requirements.txt -r requirements-study.txt
cd backend
export STUDY="$PWD/ml/study-cache"
python -m ml.study.fetch "$STUDY" --accept-cc-by-nc-sa-4
python -m ml.study.prepare "$STUDY"
python -m ml.study.cv "$STUDY" --device mps
python -m ml.study.train "$STUDY" --device mps --resume
python -m unittest discover -s tests
python -m unittest ml.study.test_study
```

Use `--device cpu` for CPU-only runs. PyTorch kernels and hardware concurrency can affect bitwise reproducibility. Training writes only to the cache. Restarting with `--resume` keeps completed trials with the same manifest and configuration and restarts any partial trial. Retain the checkpoint, manifest and training JSON together. End-to-end comparisons additionally require the original fold and refiner in `backend/ml/checkpoints/`. The optional private data folder must contain `RGB/` and `Thermal/`.

```sh
python -m ml.study.evaluate "$STUDY" --device mps
# For the local audit, add --local /path/to/Dataset to the previous command.
python -m ml.study.figure "$STUDY" test
python -m ml.study.profile_api "$STUDY" original --device mps
python -m ml.study.profile_api "$STUDY" spatial --device mps
```

To try a trained model without changing the default, launch the API with an explicit path.

```sh
THERMALGEN_CHECKPOINT="$STUDY/runs/segfly.spatial.pt" python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Run `npm run dev` from the frontend as usual. Check `/api/model-info` for kind `spatial`. For an intentional local install copy the calibrated file to `backend/ml/checkpoints/segfly.spatial.pt`. It takes precedence over other auto-discovered models. Remove that copy or explicitly point at the old fold, then restart to revert. A missing explicit spatial checkpoint produces a load error. Other explicit checkpoints and the ignore-local switch retain precedence over automatic discovery.

## Interpretation

The original API fields remain available. The new model returns a PNG of symmetric interval radii in the same 0–255 units as `intensity_png`. Clip endpoints to the valid range. Bright uncertainty pixels indicate a wider interval. The inspector reports the interval at the selected pixel. The color display uses a fixed scale for the spatial model. The model uses the native aspect ratio up to 640 px on the long side, never enlarging the input before prediction. A larger delivered PNG is resized for alignment. Only the reported model grid has predictions. Ground resolution depends on the flight geometry.

The warning compares visible-channel means and standard deviations against training percentiles. It cannot identify every novel location, material, season or lighting condition. No bounds are guaranteed on an individual pixel or a new flight. The model does not support night, extreme heat, thermometry, human heat risk decisions or forecasting. The research model and example figure use SegFly by Markus Gross, Sai Bharadhwaj Matha, Rui Song, Viswanathan Muthuveerappan, Conrad Christoph, Julius Huber and Daniel Cremers (ECCV 2026). The adapted figure is distributed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). No imagery from the private competition set is included.

## Validation follow-up and optional camera adaptation

From the backend, run the validation-only ensemble check after training. With the private data available, the following also trains separate scratch and transfer candidates for the IronRed rendering. Use an aligned visible field, such as the registered crop from the local audit, at inference. The API never silently crops arbitrary photographs to one camera's field.

```sh
python -m ml.study.ensemble_check "$STUDY" --device mps
python -m ml.study.adapt "$STUDY" /path/to/Dataset --device mps
python -m ml.study.figure "$STUDY/ironred" corridor
```

The optional output is `$STUDY/ironred/runs/ironred.spatial.pt`. Point `THERMALGEN_CHECKPOINT` to it explicitly. Both profiles identify their target through `raster.training_palette`. Neither converts between camera palettes. Use the noncommercial profile only as authorized. The private data's original restrictions still apply.

For the end-to-end check, start the backend with the desired checkpoint, run the frontend as documented and install the root Playwright dependencies and headless runtime. In the product directory run `node frontend/e2e/verify-spatial.mjs /path/to/rgb.png /path/to/aligned-gray.png http://127.0.0.1:8080/demo`. Use a matching reference at least 64 pixels on either side, with AlexNet weights cached for LPIPS. The script checks metrics, the pixel inspector, uncertainty, downloads, mobile width and reference clearing.
