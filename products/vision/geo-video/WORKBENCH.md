# Geo-Video workbench

This is a local research application for retrospective review. Its estimates cannot replace certified driving safety systems, verified incident reconstruction or legal fault determination.

[Start locally](README.md) · [Training, architecture and model cards](PHASE2.md) · [Data preparation and rights](DATASETS.md) · [Model selection](MODELS.md) · [Original benchmarks](BENCHMARKS.md)

## Review a recording

Open **Analysis → Geo-Video** at `/tools/geo-video` or use the [standalone player](http://127.0.0.1:8186/). Local development normally enables Analysis. For a production-mode local test, set `SHERPAI_ENABLE_ANALYSIS=1` at both build and start. A normal hosted build keeps the laptop tools hidden. The full local stack starts the player when its Python environment is installed. For web-only development or a production-mode local test, run `npm run dev:geo-video` separately.

1. Drop an authorized road-facing MP4, MOV or M4V. Review the probed display size, duration, rotation, codec, audio, timing and location tag. The tag alone cannot locate frames. See [input limits and accepted telemetry](README.md).
2. Select the provider, mode, object groups, confidence and MP4 overlays. Open-source CV uses NanoDet 2022nov and OpenCV paint and appearance estimates. GeoVision v2 runs the bundled trained object, lane and context graphs. YOLO11n uses the original COCO weights for road objects and the same OpenCV road estimates as NanoDet. See the [road model card](ROAD_MODEL.md) for data sources and current results. The UI checks installed assets through `GET /capabilities`. Each run records the actual provider version and settings.
3. Attach a timed GPS log, local road lines, an aligned IMU or calibration as available. Camera JSON expects numeric `focal_px`, `height_m`, `pitch_deg` and optional `center_fraction`. Verify the units and camera mount. Select **Include location in map and exports** only when authorized. Review the privacy controls before starting.
4. Analyze. All modes decode every frame. **Balanced** runs temporal analysis. **Fast scan** skips optical flow, event analysis, forecasts and saved dense layers. The custom network still computes its joint outputs. **High Accuracy** adds a center crop and suppresses duplicate boxes on NanoDet only. Its benefit depends on the scene. The progress bar uses processed presentation time. The ETA starts after three seconds and 5% coverage. A cancelled worker discards partial results. Retry from the retained source. No crash resume or partial review is available.
5. Use **Analyzed** to draw labels over the same unblurred video as **Original**. Both split panes also show the source by default. **Preview export blur** switches labeled panes to the H.264 review copies, which also serve as the fallback for unsupported browser codecs. Click a box or jump to a temporary track, step by frame, or use its first and last times. Dashed boxes mark scores below 50%. Trails show recent observed centers. The dashed gold forecast and residual circle describe an uncertain image-plane prediction. Select semantic or relative closeness layers on compatible GeoVision runs. The overlay controls only change interactive display.
6. Scrub or zoom the activity timeline to 10×. A filled bin means at least one observation. A Conditions mark indicates a change in the reported labels. Counts refer to track starts in this run. Occlusions, duplicate detections or class changes can fragment one real object into several tracks. The searchable catalog covers the first 10,000 tracks, showing up to 100 matches. The review list includes up to 160 cue times. Use the full frame and event exports for detailed analysis.
7. Select another provider under **Compare with** and choose **Compare models** on Balanced or Fast scan. Save secondary exports before changing the comparison provider. The second worker reuses the uploaded source via a local hard link, copies the selected sidecars and processes each frame independently. It never shares tracker state. Both panes draw interactive labels for the same frame. The primary pane additionally supports dense GeoVision layers. **Switch primary** changes the inspector, map and downloads. The table reports timing, tracks, lane coverage and scores. Different detector scores are uncalibrated. A higher count can indicate more false positives.
8. In **Map**, inspect recorded GPS, the dashed road projection, residuals, ambiguity and the current video location. The local north-up canvas uses a tangent approximation with a scale bar and no tile requests. Only raw fixes between the first and last decoded frame times are included after clock alignment. GPS gaps over two seconds break lines. Click a fix or observation to seek. Event triangles use a nearby fix within 250 ms. Points refer to the recording camera. There is no surveyed object location.
9. In **Audit**, filter the current run by observation, minimum score, UTC date or WGS84 bounds in west, south, east, north order. Dates need dated telemetry. Consecutive sightings of paint, stop signs or lights can form groups with up to three evidence links. Select evidence to decode a still from the review copy. Review the blurring. Save decisions with **Save reviewed GeoJSON** before leaving. Decisions are temporary, specific to a run and separate from model results. The [repeat-survey utility](audit.py) compares eligible sites across exports. It never links people across recordings.
10. **Export** offers silent H.264 MP4, streaming NDJSON, frame CSV, JSON summary, event evidence and WGS84 GeoJSON. The summary includes metadata, settings, counts, score histogram, coverage, timing and limitations. CSV embeds arrays as JSON. NDJSON preserves individual observations, including motion estimates and available dense layers. The MP4 uses the overlays chosen before processing. No audio, Parquet or GeoPackage output. A missing geographic position stays null.

## Storage, privacy and boundaries

Set `GEOVIDEO_DATA_DIR` before startup to a private local parent outside the repository. The default is the OS temporary directory. Each process owns a private temporary folder and random per-upload subdirectories. Local model files live separately under ignored `weights/` and `lab/`. The export tab shows logical bytes for the current run, including the source. Do not add paired totals to estimate disk space because their source is shared.

**Clear analysis files** deletes both runs' outputs and uploaded sidecars, retaining the selected recording for retry. **Delete recording** also deletes the service copies. The selected original on disk and downloaded files stay under user control. Expiry, shutdown and recovery after an unclean stop are described in the [service contract](README.md). Reloading loses the private handle. There is no public file listing.

The [loopback API](api.py) extends the base contract with POST `/videos/{key}/compare?provider=yolo` (choose a different provider from `open-source`, `geovision`, `yolo`, and `sam3`, or omit the query for the default comparison), DELETE `/videos/{key}/results` and GET `/videos/{key}/files/{name}` for allowlisted completed files. A fresh comparison returns its own key. Keep these bearer URLs private. Do not enable access logging. The service uses origin and host checks, no cross-origin API, bounded uploads, fixed internal paths, pinned local models, separate child processes, deadlines and resource checks. The web gate protects navigation. Anyone with local machine access and a valid handle can access that job. No tenant isolation or encryption at rest is provided.

Face and lower-vehicle blurring default on for exported video and audit evidence. The interactive preview switch leaves these settings unchanged. Dedicated regional plate detection requires explicit opt-in. Blurring can miss small faces, plates and burned-in text, or obscure road pixels after false detections. Structured fields omit coordinates by default, but can contain sensitive motion and time data. The separate [authorized crop OCR utility](README.md) does not run in the video pipeline. There is no biometric identification, cabin monitoring or driver identification. Driver behavior cannot be inferred reliably from camera motion alone.

Do not expose this service publicly. A future hosted design would need authenticated job ownership, tenant-scoped encrypted storage, an isolated decode sandbox, quotas, audited deletion, monitored dependency patching, model licensing and privacy review. No sensitive staging deployment is configured.

## GeoVision v1 evaluation on 15 December 2026

For the current player, see the [GeoVision v2 results](ROAD_MODEL.md).

**Keep Open-source CV Balanced as the default.** On the public Kranj recording, GeoVision missed 28 of 29 labeled cars at the tracking operating point. The extra NanoDet pass recovered more small cars there, at higher cost and with worse performance on the standard generated test. One small real-world sample cannot establish that High Accuracy improves every drive.

| Pipeline | Kranj car AP50 | AP50–95 | Precision / recall | IDF1 | ID switches | Small recall |
|---|---:|---:|---:|---:|---:|---:|
| [NanoDet](reports/release/nano.json) | .617 | .255 | .720 / .621 | .556 | 3 | .500 |
| [NanoDet with center crop](reports/release/detail.json) | .817 | .400 | .794 / .931 | .857 | 0 | .909 |
| [GeoVision v1](reports/release/geovision.json) | .020 | .002 | .063 / .034 | .044 | 0 | .000 |

These are repeated measurements on 15 labeled frames from one recording, with the same restricted scoring region and approximate boxes as [Phase 2](PHASE2.md). They are held out from training. After inspecting those results, the release comparison is exploratory. Zero switches with very few matches gives little evidence of stability. False positives include the camera vehicle's hood and background objects. They can cause excess blur.

GeoVision was trained from scratch on 1,000 generated frames across 200 drives. NanoDet uses the external COCO detector described in the [model register](MODELS.md). The linked JSON files include every class's AP50, precision, recall and support. On 120 held-out generated frames, eight-class mAP50 was .246 for NanoDet, .229 with the center pass and .552 for GeoVision. GeoVision scored .950 on cars but .103 on motorcycles. NanoDet did better on generated traffic lights (.750 vs .535). On the 120-frame shifted set, mAP50 was .067, .067 and .497 respectively.

| Generated test | Paint IoU | Surface IoU | Six-class semantic mIoU | Relative closeness MAE |
|---|---:|---:|---:|---:|
| NanoDet + OpenCV | .265 | .300 | unavailable | unavailable |
| Center pass + OpenCV | .267 | .296 | unavailable | unavailable |
| GeoVision | .437 | .896 | .756 | .017 |

No reliable real-road lane, segmentation, metric depth, traffic-event or weather scores are available. The [temporal tests](tests/test_temporal.py) cover known input sequences, including missing inputs. The integration test checks aligned braking candidates. The [replay](reports/release/replay.json) found five matched forecasts out of 21 eligible instances for Balanced NanoDet, with 59.45 px final displacement error at 0.4 s. GeoVision had no matched forecasts. No validated near-miss, collision, traffic-state, traffic violation or fault determination exists. GeoVision crosswalk pixels have no independent site validation. The RDD2022 [pavement experiment](PHASE2.md) failed acceptance, so the workbench cannot assess potholes, cracks, deterioration or guardrail defects. Never interpret an unavailable capability as a negative finding.

## GeoVision v1 performance and verification

A fresh process per mode ran the same 157-frame 640 × 360 Kranj segment on an Apple M5 Pro with CPU ONNX, default privacy, tracking and both MP4 encodes. Worker time includes model construction and processing, excluding fixture preparation, interpreter startup, upload and queueing. Throughput uses 5.2 seconds between first and last timestamps. Peak RSS includes libraries and clip preparation. No GPU allocation is inferred.

| Mode | Primary fps | Worker fps | Seconds | Video s / wall s | Peak MiB |
|---|---:|---:|---:|---:|---:|
| NanoDet Balanced | 123.6 | 37.0 | 4.24 | 1.23 | 293.75 |
| NanoDet Fast | 128.7 | 40.0 | 3.93 | 1.32 | 288.94 |
| NanoDet High Accuracy | 67.4 | 30.5 | 5.16 | 1.01 | 287.30 |
| GeoVision Balanced | 964.7 | 45.3 | 3.47 | 1.50 | 303.06 |
| GeoVision Fast | 961.5 | 46.9 | 3.34 | 1.55 | 297.78 |

The replay JSON gives seconds for setup, decode, preprocessing, ONNX, detector decoding, tracking and flow, road decoding, sensor lookup, temporal analysis, dense maps, indexing, redaction and rendering with encoding. GeoVision's shared graph computes several heads together. Splitting its inference time into fabricated per-head numbers would be misleading. On Balanced NanoDet, privacy used 1.52 s, the graph .88 s, road decoding .60 s and rendering plus encoding .49 s. GeoVision still runs NanoDet for privacy, accounting for much of the 2.48 s privacy stage. Setup took about 25 ms in these pre-imported runs. The API incurs separate process startup.

The worker reuses sessions and the face detector input size within a run, avoids a redundant same-size frame copy, and streams frames through both encoders. Separate analyses decode again. Full-resolution frame caching, persistent inference workers and batched temporal processing were deferred to bound memory, keep private jobs isolated and preserve sequence order. The player keeps five 120-frame pages, a 1,000-bin timeline per category and a cached map background. See [earlier hardware tests](BENCHMARKS.md) for VideoToolbox, Core ML and INT8 results. ONNX CPU inference and MPS training are the supported Mac paths.

The [headless playback sample](reports/release/ui.json) measured approximately 44 fps at 1.5× with no reported dropped frames. Four seeks including two display callbacks took 33–67 ms, including about .2–.3 ms of synchronous canvas and label work. These short tests exclude asynchronous raster completion. [Ten consecutive jobs](reports/release/scenarios.ndjson) peaked at 234–329.44 MiB of worker RSS. After deletion and browser garbage collection the JS heap stayed between 1.52 and 1.65 MiB. This is a short smoke test, not a long-running leak guarantee. The nine road scenarios are synthetic and the highway clip is a photographic zoom. The duration test uses sparse timestamps near 30 minutes. Sustained 4K operation and real adverse-weather accuracy remain unverified.

The branch passed 43 Python tests, Ruff, web lint and types, production builds, 33 Node tests, the account-outage check and 2,075 crossing controls. The full production-mode web retest passed 345 checks, including Driving, World Simulation, Real Estate and the Analysis sidebar. Its 11 service-dependent cases also passed separately. Nine Mapping cases ran with disposable PostGIS, PySpark and MapDiff using the existing annotated fixtures. Two Satellite cases ran with the local gateway and test-provided imagery and detection responses. An additional signed-in iframe check uploaded the Kranj clip, processed and played it, entered fullscreen, verified 157 frames, deleted the recording and navigated to Satellite. The workbench test also covers switching to Original before clearing results, disabling frame controls until a new index exists, and rerunning Fast scan and High Accuracy on the retained source. The browser tests blocked non-loopback requests for workbench and sequential scenarios. That is a browser-level check, not an OS network sandbox.

### Reproduce

Use [setup](README.md), the [fixture generator](BENCHMARKS.md), the [training and Kranj preparation steps](PHASE2.md) and a running local service. Run from this directory with its virtual environment active. Use the repository's Playwright installation with its headless Chromium runtime. Keep all generated files in a private directory.

```sh
ruff check .
ruff format --check .
python -m pytest -q
python -m vision.evaluate nano
python -m vision.evaluate detail
python -m vision.evaluate geovision
for provider in open-source geovision; do
  python -m vision.replay "$provider" --mode balanced
  python -m vision.replay "$provider" --mode fast
done
python -m vision.replay open-source --mode detail
python -c 'from pathlib import Path; from vision.replay import clip; clip(Path("/tmp/geov-samples/kranj.mp4"))'
node tests/player.mjs /tmp/geov-samples/highway.mp4
node tests/phase2.mjs /tmp/geov-samples/curve.mp4
out="$(mktemp -d)"
node tests/workbench.mjs /tmp/geov-samples "$out"
node tests/scenarios.mjs /tmp/geov-samples
python tests/check_downloads.py "$out"
ogrinfo -ro -al -so "$out/checked.geojson"
```

For site checks follow [CI](../../../.github/workflows/ci.yml). Set `TEST_GEOVIDEO_LOCAL=1` for the iframe assertion with port 8186 listening. The macOS PyAV and OpenCV wheels warned about duplicate FFmpeg Objective-C classes during direct replays. FastAPI's test client also warned about its HTTPX adapter. These warnings did not prevent decoding or the tests.

### Screenshots

[Analysis menu](docs/screenshots/workspace-menu.png) · [Setup](docs/screenshots/setup.png) · [Track inspection](docs/screenshots/inspection.png) · [Comparison](docs/screenshots/comparison.png) · [Map fixture](docs/screenshots/map-fixture.png) · [Mobile audit fixture](docs/screenshots/review-mobile.png)

The inspection and comparison screenshots show resized, blurred and annotated frames from Renato Lozinšek's [On the Road – Driving through Kranj](https://commons.wikimedia.org/wiki/File:On_the_Road-_Driving_through_Kranj.webm), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The visible mistakes are real model outputs. The map and mobile screenshots use a generated road, a synthetic GPS log and a test reviewer decision. The v2 player bundles the [sample excerpts](ui/samples/catalog.json) and [model graphs](vision/checkpoints/road_v2/manifest.json).
