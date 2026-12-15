# GeoVideo

Open **Analysis → GeoVideo** in the local SherpAI workspace to review road-facing footage. This Phase 1 prototype processes one upload at a time on the local machine. It makes no calls to inference services. Use authorized footage only. Check every redaction before sharing.

## Run locally

Use Python 3.11 on macOS or Linux, uv and the repository's Node installation. From the repository root run the following once. The installer fetches about 4.04 MB of model files and checks their SHA-256 digests. Nothing downloads at inference time.

```sh
cd products/geo-video
uv venv --python 3.11
uv pip install -r requirements-dev.txt
.venv/bin/python weights.py
cd ../..
npm run dev:geo-video
```

The standalone [local player](http://127.0.0.1:8186/) is ready when Uvicorn reports startup. Keep the service in its own terminal. In a second terminal run the normal SherpAI stack, or just the web workspace with local test accounts configured per the [web guide](../../apps/web/README.md).

```sh
npm ci
npm run dev:site --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3916
```

Sign in and open [GeoVideo in Analysis](http://127.0.0.1:3916/tools/geo-video). The existing Analysis visibility gate applies. The service has its own loopback origin, separate from other companions and their credentials. Do not expose it through a tunnel, reverse proxy or public interface. Use one Uvicorn process with access logging disabled. No hosted URL is configured.

## Review a drive

1. Choose or drop an MP4, MOV or M4V. Check duration, display size, codec, rotation and optional file location. Original playback uses the selected local file. Browser codec support varies. Use the H.264 review copy if the original won't play.
2. Set a confidence threshold for new tracks. Choose objects, markings and the surface estimate independently. Detection may still run privately to blur faces and lower vehicle regions even when object results are off. Plate detection is separate, opt-in and region-specific. There is no text recognition or identity matching.
3. Analyze. The worker decodes every frame. Progress uses decoded presentation time and metadata duration. Frame estimates can change. Cancel and rerun from the original if needed. Replacing an analysis removes the previous outputs.
4. Switch between the original and the silent processed video. Use frame steps, a class filter, confidence and layer controls. Track age measures elapsed time since the first detection and includes brief gaps. Trails show up to 12 observed centers. Gold boundaries show fits to visible paint. White dots show the estimated center. Teal marks a surface candidate based on appearance. None of these estimates establishes a safe path.
5. Check review cues before exporting. A crossing refers to the **image center**, not a predicted collision. Signals have unknown state and no lane assignment. Display filters do not change exports. Download the annotated MP4 or line-delimited JSON. Both MP4 outputs omit audio and source metadata. Location is omitted from structured data by default.
6. Delete the recording when done. Before analysis, recordings expire after one hour. After processing, retention is 1, 6 or 24 hours, with cleanup every 30 seconds. Closing or reloading the page loses the private handle. A graceful service stop removes all jobs. A forced crash may leave a private temporary directory with prefix `sherpai-geovideo-`. Files are not encrypted at rest. Deletion does not affect the original on your computer or downloaded exports.

## Implementation and contract

- [API](api.py) accepts raw byte streams at POST /videos?ext=mp4. It checks the extension and declared length, writes a generated private path, and calls the [media probe](media.py). Set GEOVIDEO_MAX_BYTES to override 2 GiB. One square-pixel video stream with an ftyp header, up to 4096 pixels on either axis and 8,847,360 pixels total, 120 fps, 108,000 frames and 30 minutes. The decoder allows H.264, HEVC, MPEG-4 Visual, AV1 and VP9 in these containers. Tested examples use H.264. Unsupported timing, corruption or changed geometry can also fail during analysis.
- Requests that change state require X-GeoVideo set to 1. Only same-origin browser writes are accepted. A random 256-bit handle authorizes access to one upload. Keep the handle and any URLs containing it private. No listing endpoint, cross-origin API, arbitrary path, arbitrary model or public raw file endpoint. This assumes a trusted single-user machine. It does not provide account-based isolation from a malicious local process.
- POST /videos/{key} takes the strict [Options schema](models.py). GET returns status, timings and progress. POST /videos/{key}/cancel terminates the child and removes partial files. DELETE /videos/{key} removes the entire job. Retry creates a new session. There is no durable queue or crash resume. Eight live uploads maximum, one probe and one analysis at a time. [Workers](worker.py) run with a minimal environment, a 35-second probe deadline, three-hour analysis deadline, CPU and per-file size limits and a sampled 3000 MiB peak RSS guard. This is process isolation with limits, not a hardened sandbox. Keep PyAV patched. Allow disk space for two separate outputs and observations.
- The provider owns preprocessing, ONNX execution, postprocessing and release. It returns display-space detections. The [tracker](tracking.py), [road analysis](scene.py), [redaction and renderer](render.py) and [player](ui/player.js) operate on the common schema. Replace the frame iterator for future streaming and keep state per session. No persistent biometric identifiers.
- Schema 1.0 NDJSON begins with session configuration, file metadata, model version and device. Subsequent lines validate as Observation. Each row identifies the video, job, zero-based frame, seconds since first presentation, model estimates, pixel geometry, cues and calibration status. Box coordinates are exclusive xyxy, origin top left after rotation. Model scores and lane support fractions are different measures. Image shift is a robust optical-flow displacement in pixels. Group by session and track for the full trajectory and last appearance. Missing geometry is empty. Unsupported values are absent, unknown or null. ISO 6709 is a file-level location with unknown uncertainty. It is never assigned to an object or interpolated as a route.
- GET /videos/{key}/index returns first timestamps of 120-frame pages. GET /videos/{key}/frames/{n} returns one page. The player keeps at most five pages and uses frame callbacks or timeupdate plus seek events. The files endpoint supports byte ranges. A 90 kHz output clock preserves unequal frame spacing. Odd dimensions are padded by one pixel when necessary. The final frame duration uses the encoder's nominal rate.

See [measured results and test commands](BENCHMARKS.md) and [model decisions and Phase 2 plan](MODELS.md).
