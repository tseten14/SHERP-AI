# Geo-Video

The GeoVision option runs the locally trained v2 road release. It includes a fine-tuned YOLO11n object detector and the GeoVision lane and road network. [Training, held-out results and model sources](ROAD_MODEL.md).

Open **Analysis → Geo-Video** in the local SherpAI workspace to review road-facing footage. This local research prototype processes one upload at a time on the local machine. It makes no calls to inference services. Use authorized footage only. Check every redaction before sharing.

**Open-source CV is the recommended default.** GeoVision v2, pretrained YOLO11n, **SAM 3** and **SAM 3.1** are available for comparison. Both SAM options need the Hugging Face token in `apps/web/.env.local` (`HF_TOKEN`), accepted for [facebook/sam3](https://huggingface.co/facebook/sam3) and [facebook/sam3.1](https://huggingface.co/facebook/sam3.1). SAM 3 also needs `uv pip install -r requirements-ml.txt` in this directory. SAM 3.1 needs the official `sam3` package already installed in `.venv`. The integrated `npm run dev` forwards `HF_TOKEN` when present. The [v1 experiment](PHASE2.md) documents the original generated-data baseline. None of these models is suitable for live driving decisions.

See the [workbench guide and release measurements](WORKBENCH.md) for screenshots, comparison, GPS review, limitations and reproducible tests.

## Run locally

Run `npm run dev` from the repository root. The integrated launcher starts Geo-Video on port 8186. On the first run it uses uv to prepare a Python 3.11 environment and fetches about 4.04 MB of verified model weights. Install uv or make it available on your PATH if the launcher reports it missing. Later starts reuse the local files. Nothing downloads at inference time.

Open [Geo-Video](http://localhost:3000/tools/geo-video) under **Workspaces → Analysis**, directly below **CV Scan Satellite**. If you open it while setup is running, wait for the Geo-Video startup message in the terminal and select **Try again**. If an unrelated service occupies port 8186, the terminal reports the conflict. The player follows the website theme.

For the standalone [local player](http://127.0.0.1:8186/), run `npm run dev:geo-video`. It uses the same setup and stays running when the main stack closes. To pair it with just the web workspace, configure local test accounts per the [web guide](../../../apps/web/README.md) and run these commands in a second terminal.

```sh
npm ci
npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3916
```

Sign in and open [Geo-Video in Analysis](http://127.0.0.1:3916/tools/geo-video). The existing Analysis visibility gate applies. The service has its own loopback origin, separate from other companions and their credentials. Do not expose it through a tunnel, reverse proxy or public interface. Use one Uvicorn process with access logging disabled. No hosted URL is configured.

## Review a drive

Choose **Browse samples** to load one of ten road-scene excerpts or the original Kranj fixture. Each locally bundled clip describes what to inspect. Choose a model and select **Analyze video**. The ONNX detectors run on the local CPU. SAM uses Metal when it is available.

- **Open-source CV (NanoDet + OpenCV)** uses NanoDet for objects and OpenCV for lanes and surface estimates.
- **SherpAI GeoVision v2 (PyTorch-trained)** uses the fine-tuned object detector and the trained lane and road network.
- **YOLO11n (pretrained COCO)** uses the original Ultralytics COCO detector for the supported road classes with OpenCV lanes and surface estimates. It loads a separate [ONNX checkpoint](vision/checkpoints/yolo11n/yolo11n.onnx) under the [Ultralytics license](vision/checkpoints/road_v2/YOLO-LICENSE.txt).
- **SAM 3 (Meta, promptable)** uses text prompts for road users and signs, then OpenCV for lanes and surface estimates. It runs on every frame at native resolution. The network resizes to 1008 internally. One image encoding is shared across the prompts. Each object is a colored silhouette. The other detectors keep rectangles. Set `GEOVIDEO_SAM3_FRAME_STRIDE` above 1 only to sample frames, and `SAM3_DASHCAM_PROMPTS` to replace the prompt list. SAM raises the worker memory cap to 10 GiB by default (`GEOVIDEO_SAM3_PEAK_MB`). Privacy blurring reuses SAM detections instead of loading a second NanoDet.
- **SAM 3.1 (Meta, video tracker)** loads `facebook/sam3.1` through `vision/sam31.py`. It tracks cars, trucks, buses and people from the first frame and returns a silhouette per object. The first run downloads the multiplex checkpoint. On a Mac it sends the CUDA-only calls to Metal, with a CPU fallback for kernels Metal does not implement.

The [sample catalog](ui/samples/catalog.json) credits each recording and links to its source and license. The excerpts were trimmed, resized where needed, and encoded as silent MP4s under their listed footage licenses. These recordings have no reviewed object, lane, or weather ground truth for scoring these models.

1. Choose or drop an MP4, MOV or M4V. Check duration, display size, codec, rotation and optional file location. Original playback uses the selected local file. Browser codec support varies. Use the H.264 review copy if the original won't play.
2. Set a confidence threshold for new tracks. Choose objects, markings and the surface estimate independently. Detection may still run privately to blur faces and lower vehicle regions even when object results are off. Plate detection is separate, opt-in and region-specific. The video service never reads identifiers. Authorized reviewers can separately use the single-crop utility below.
3. Analyze. The worker decodes every frame. Progress uses decoded presentation time and metadata duration. Frame estimates can change. Cancel and rerun from the original if needed. Replacing an analysis removes the previous outputs.
4. Switch between **Original** and **Analyzed** to toggle labels on the same source video. The labeled view is muted. Enable **Preview export blur** to inspect the privacy-filtered H.264 copy. The player falls back to this copy if the browser cannot play the original codec. Use frame steps, a class filter, confidence and layer controls. Track age measures elapsed time since the first detection and includes brief gaps. Trails show up to 12 observed centers. Gold boundaries show fits to visible paint. White dots show the estimated center. Turn on **Surface** to see a teal road surface estimate based on appearance. None of these estimates establishes a safe path.
5. Check review cues before exporting. A crossing refers to the **image center**, not a predicted collision. Signals have unknown state and no lane assignment. Face and lower-vehicle blurring default on for video exports and audit evidence. Set **Export privacy & storage** before analysis. Display filters do not change exports. Download the annotated MP4 or line-delimited JSON. Both MP4 outputs omit audio and source metadata. Location is omitted from structured data by default.
6. Delete the recording when done. Before analysis, recordings expire after one hour. After processing, retention is 1, 6 or 24 hours, with cleanup every 30 seconds. Closing or reloading the page loses the private handle. A graceful service stop removes all jobs. A forced crash may leave a private temporary directory with prefix `sherpai-geovideo-`. Files are not encrypted at rest. Deletion does not affect the original on your computer or downloaded exports.

## Implementation and contract

- [API](api.py) accepts raw byte streams at POST /videos?ext=mp4. It checks the extension and declared length, writes a generated private path, and calls the [media probe](media.py). Set GEOVIDEO_MAX_BYTES to override 2 GiB. One square-pixel video stream with an ftyp header, up to 4096 pixels on either axis and 8,847,360 pixels total, 120 fps, 108,000 frames and 30 minutes. The decoder allows H.264, HEVC, MPEG-4 Visual, AV1 and VP9 in these containers. Tested examples use H.264. Unsupported timing, corruption or changed geometry can also fail during analysis.
- Requests that change state require X-GeoVideo set to 1. Only same-origin browser writes are accepted. A random 256-bit handle authorizes access to one upload. Keep the handle and any URLs containing it private. No listing endpoint, cross-origin API, arbitrary path, arbitrary model or public raw file endpoint. This assumes a trusted single-user machine. It does not provide account-based isolation from a malicious local process.
- POST /videos/{key} takes the strict [Options schema](models.py). GET returns status, timings and progress. POST /videos/{key}/cancel terminates the child and removes partial files. DELETE /videos/{key} removes the entire job. Retry creates a new session. There is no durable queue or crash resume. Eight live uploads maximum, one probe and one analysis at a time. [Workers](worker.py) run with a minimal environment, a 35-second probe deadline, three-hour analysis deadline, CPU and per-file size limits and a sampled 3000 MiB peak RSS guard. This is process isolation with limits, not a hardened sandbox. Keep PyAV patched. Allow disk space for two separate outputs and observations.
- The provider owns preprocessing, ONNX execution, postprocessing and release. It returns display-space detections. The [tracker](tracking.py), [road analysis](scene.py), [redaction and renderer](render.py) and [player](ui/player.js) operate on the common schema. Replace the frame iterator for future streaming and keep state per session. No persistent biometric identifiers.
- Schema 1.1 NDJSON begins with session configuration, file metadata, model version and device. Subsequent lines validate as Observation. Each row identifies the video, job, zero-based frame, seconds since first presentation, model estimates, pixel geometry, cues and calibration status. Box coordinates are exclusive xyxy, origin top left after rotation. Model scores and lane support fractions are different measures. Image shift is a robust optical-flow displacement in pixels. Group by session and track for the full trajectory and last appearance. Missing geometry is empty. Unsupported values are absent, unknown or null. ISO 6709 is a file-level location with unknown uncertainty. It is never assigned to an object or interpolated as a route.
- GET /videos/{key}/index returns first timestamps of 120-frame pages. GET /videos/{key}/frames/{n} returns one page. The player keeps at most five pages and uses frame callbacks or timeupdate plus seek events. The files endpoint supports byte ranges. A 90 kHz output clock preserves unequal frame spacing. Odd dimensions are padded by one pixel when necessary. The final frame duration uses the encoder's nominal rate.

See the [Phase 2 model card and reproducible experiments](PHASE2.md), [datasets and licensing](DATASETS.md), [original regression fixtures](BENCHMARKS.md) and [Phase 1 screening](MODELS.md).

## Model and sensor setup

The pipeline selector checks `GET /capabilities`. All three options require the verified weights from the setup step. GeoVision v2 also verifies its three bundled ONNX graphs at load. YOLO11n verifies its own graph before inference. All providers use the same private upload and export format. After a Balanced or Fast scan, choose another provider under **Compare with** and click **Compare models**. Save any secondary exports before replacing that comparison. Save exports before using **Change settings** to replace a run. GeoVision adds six scene classes, relative closeness and experimental day, night, cloud, rain, snow, fog, glare and low-visibility scores. A redder closeness pixel means a stronger relative response. The map has no units. Thresholded scores may be unknown. No supported pavement model is installed into the player.

**Optional inputs.** Under **GPS, motion & roads**, attach local files up to 4 MiB each. The API streams each to `POST /videos/{key}/sidecars/{slot}` before analysis. Slots are `telemetry`, `imu` and `roads`. The video stays local. The recording and sidecars share deletion and expiry. Keep coordinate export off unless location sharing is authorized. Scrub visible GPS overlays separately. Metadata controls cannot remove text already burned into pixels.

* GPS accepts UTF-8 CSV, timed GPX trackpoints with a timezone, or checksummed active NMEA RMC sentences. GPX supports a numeric `extensions/accuracy_m` child. GPS and IMU can share a CSV. A separate CSV for IMU readings overrides overlapping motion fields. Supply measured values only.
* CSV time `t` is elapsed seconds. GPX and RMC start at the first accepted timestamp. For each clock the video time equals elapsed seconds multiplied by (1 + drift_ppm / 1,000,000) plus the corresponding offset. The API uses a shared drift parameter and separate offsets. Times must increase. Sensor values must be finite. At most 100,000 records per log. IMU interpolation stops across gaps over 0.25 s, GPS and speed across gaps over 2 s. No extrapolation. Implausible position jumps are discarded. Latitude is limited to ±85° for local mapping.
* Use WGS84 decimal degrees, speed in m/s, horizontal uncertainty in m, linear acceleration in m/s² and angular rates in rad/s. Only check alignment for verified, gravity-corrected vehicle axes with forward positive x and yaw about z. Example CSV for testing only follows.

```csv
t,lat,lon,accuracy_m,speed_mps,ax,ay,az,gx,gy,gz
0,42,-83,6,8,0,0,0,0,0,0
0.1,42.000007,-83,6,8,0,0,0,0,0,0
```

* Roads are an optional local GeoJSON FeatureCollection of LineStrings with stable feature IDs and [longitude, latitude] pairs within 50 km of the first point. Use an authorized extract, for example a local centerline layer prepared with QGIS. A local tangent approximation and spatial index avoid sending coordinates to a routing service. The matcher scores distance, movement continuity and segment changes. It does not solve junction topology or travel direction. Missing accuracy, high residuals and competing segments mark ambiguity. Parallel streets can still be misassigned. The original fixes and projections remain separate.
* For calibration, use rectified square-pixel footage with a fixed forward camera. Provide focal length in display pixels, mount height in meters and downward pitch in degrees. Vertical principal point is assumed centered. The API supports a horizontal center fraction. Stabilization crops, lens distortion, hills, roll, suspension movement, occluded tires and incorrect mounting values invalidate estimates. Leave fields blank when unknown. Example utilities fit sensor/video pairs and derive pinhole values from display width, height, measured horizontal FOV, horizon row and mount height. Replace every example value with a measurement before use.

```sh
python calibrate.py --pair 0 1 --pair 100 101.02 --pair 200 201.04
python calibrate.py --camera 1920 1080 90 490 1.45
```

**Interpreting review cues.** Tracked centers are observations. The dashed forecast uses a linear image fit over up to one second and projects 0.5 s forward. Its marker reflects fit residuals with a minimum size for visibility. It has no calibrated probability. Sparse Lucas–Kanade displacement is in pixels. With calibration, two-view pose requires distributed inliers and rejects strong planar explanations. Translation has unknown scale. No speed is derived from flow. The CPU approach keeps the worker small. Dense flow and persistent SLAM remain unevaluated. A [Depth Anything alternative](MODELS.md) was screened separately. The current relative head uses temporal smoothing and box median association. Only the independent calibrated ground-contact projection produces longitudinal meters.

A visual lane offset is measured in lane widths between visible boundaries. A sustained offset above 0.45 widths is a review cue, including deliberate lane changes. Paired red brightening and one-sided periodic changes are possible lamp patterns. Exposure changes can suppress observations. Reflections, occlusion and vehicle orientation remain unresolved. These cues cannot prove braking, intent or unsafe driving.

The API exposes acceleration, yaw, TTC and headway thresholds. Defaults are 3.5 m/s², 0.6 rad/s, 2 s and 1 s. They are experimental. Headway requires a supplied speed above 4 m/s and near-center geometry. Conditional TTC requires at least four samples spanning at least 0.3 s, sufficient closing rate, acceptable fit residuals and lateral overlap now and at the projected intersection within six seconds. A missing estimate does not establish safety. An observed light has no stop-line or lane assignment. The system cannot determine red-light violations, legal fault or a collision.

**Exports.** `observations.ndjson` adds optional measurements, relative pose, display-space forecasts and calibration status. GeoVision raster fields carry base64 PNGs. `semantic_png` uses IDs from [data.py](vision/data.py) and `closeness_png` uses 0–255. `events.json` stores up to 2,000 merged candidate intervals, evidence frame indices, related tracks, support, calibration and availability flags. The player lists at most 160 moments. Pair evidence with the corresponding review MP4. No additional raw stills are saved. `sites.geojson` contains camera observation sites for visible paint, stop signs and signals. Without location authorization the observations have null geometry. With permission it includes raw fixes and available road projections only from the first through the last decoded frame, after clock alignment. Adjacent samples may support interpolation at frame times. Never interpret the camera position as the surveyed object's position.

Within a recording the audit merges same-kind track observations over gaps up to 1.5 s and within 20 m when located. With no GPS only temporal grouping is possible. For repeat surveys run the following command only on authorized exports. The script groups nearby observation sites within 8 m when both fixes report accuracy at most 10 m, rejecting conflicting matched segments. GPX/RMC times support first and last dates. CSV elapsed seconds supply no calendar dates. Cluster counts refer to observations and may combine distinct assets. The comparator cannot infer a missing asset or modify map data.

```sh
python audit.py lab/drive-a.geojson lab/drive-b.geojson > lab/comparison.geojson
```

**Optional local OCR on macOS.** Dedicated regional plate detection requires an explicit checkbox. Lower-vehicle and face blurring default on. For a single manually cropped plate you are authorized to review, compile the separate Apple Vision command with local developer tools. Use a private, unrecorded interactive terminal. The video service has no OCR endpoint. No text enters job data, persistent history or ordinary exports. Only a single line of 5–8 uppercase ASCII letters or digits with score at least 0.92 can be displayed. Unsupported formats and ambiguous reads remain unknown. The score is uncalibrated. Only a synthetic crop was tested.

```sh
mkdir -p lab
swiftc plate_review.swift -o lab/plate-review
lab/plate-review --authorized-crop < lab/authorized-crop.png
```

Press Return to clear the temporary display and exit. The utility does not delete your input. Delete it separately, along with any downloaded exports, when finished. Terminal capture and OS backups can retain sensitive material. No identity matching, owner lookup or cross-recording vehicle history is supported.

For the player regression suite, generate the small [fixture clips](BENCHMARKS.md), start the local service with all three providers installed, then run the following headlessly from this directory.

```sh
node tests/player.mjs /tmp/geov-samples/highway.mp4
node tests/phase2.mjs /tmp/geov-samples/curve.mp4
node tests/workbench.mjs /tmp/geov-samples /tmp/geov-results
.venv/bin/python tests/check_downloads.py /tmp/geov-results
```
