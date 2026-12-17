# Edit and render

The editable timeline is Python and JavaScript. The working copy uses Apple Silicon, Python 3.11, macOS Helvetica Neue, FFmpeg 9 and Node 22+. Keep renders outside the application. Run the shell examples from this film directory unless indicated.

## Use the local production folder

Point `CACHE` at a working copy of the original captures. The homepage edit reads the image sequences, selected turn, depth arrays, `geo/observations.ndjson`, `journey.json` and `cv.json`. Keep `kokoro.onnx` and `voices.bin` at the cache root to synthesize the narration locally. The Git checkout alone contains the code, board, captions, reports and distribution copies. It needs that cache or a new recording before it can regenerate the master.

```sh
export CACHE="$PWD/cache"
uv venv --python 3.11 .venv
source .venv/bin/activate
uv pip install -r project/requirements.txt
ln -s "$(python -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')" "$VIRTUAL_ENV/bin/ffmpeg"
python project/produce.py inventory 10 draft
python project/produce.py voice mix frames film board verify-film
```

The first command through the project’s stdio MCP lists cached frames and weight files, retrieves shot 10 and renders 120 small previews. The second composites all frames and writes new deliverables to `$CACHE/exports/`, and writes the storyboard and narration sheet to `$CACHE/`. This only needs local files. Skip the voice and mix stages to reuse a completed homepage soundtrack and captions. Allow several GB of scratch space. To check only the committed videos, run `CACHE="$PWD" python project/verify.py Web 30s 15s` in a working copy. This writes three motion reports.

| Edit | File | Rebuild |
| --- | --- | --- |
| Timing, transitions, type, telemetry, contour reveal, grade, end mark | [edit.py](project/edit.py) | `frames film board verify-film` |
| Script, cue windows, pronunciation | [home_voice.py](project/home_voice.py) | `voice mix film board verify-film` after supplying Kokoro files |
| Score, panning, engine, wind, ducking and mix | [mix.py](project/mix.py) | `mix film verify-film` |
| Cutdowns, portrait tracking, poster, thumbnail | [campaign.py](project/campaign.py) | `campaign-voice exports verify` |
| Codecs and chapter markers | [export.py](project/export.py) | `exports verify` |
| Prompt directions | [shots.tsv](project/shots.tsv) | `board` extracts frames at the listed midpoints. Apply camera changes separately in capture or edit code. |

For the homepage, copy the approved `SHERP-AI-Web.mp4` and `SHERP-AI.vtt` from `$CACHE/exports/` into `apps/web/public/film/` as `physical-world.mp4` and `physical-world.vtt`. Keep matching copies in `exports/` alongside `SHERP-AI.srt`. The `film` stage renders only the two long versions. The short editions use [their own script](project/voice.py). Regenerating them with `exports` will incorporate the latest picture and music. For an unchanged short campaign, copy its original MP4 and SRT files into the working export folder and run `verify` to refresh the four-file hash report.

After replacing `physical-world.webp`, run `node apps/web/scripts/prepare-film-preview.mjs` from the repository root to refresh the two thumbnails used on Home and sign-in.

Pass each listed sequence after `python project/produce.py`. Use `python project/edit.py resume` only to finish an interrupted render with unchanged sources. To inspect a rendered edition by second use `python project/review.py Master` or substitute Web, 30s or 15s. The finished cuts use baked editorial labels and optional spoken captions.

[MCP server](project/studio.py) and [queue client](project/produce.py) run locally over stdin/stdout. Another MCP host can launch the venv Python with the absolute path to studio.py, CACHE and the same PATH. ROOT is required for the atlas stages. The tools are inventory, shot and render. The render tool accepts only named stages and serializes jobs in one server. A weight file count does not establish readiness. Raw browser capture and product inference run separately through [record.sh](project/record.sh).

## Re-record from the source application

Use a dedicated app checkout for ROOT. Production captured commit `0bdf29c` with ephemeral Playwright camera hooks in the local Next development bundle. Changes to renderer method names, buttons or bundle output may require updating [capture.cjs](project/capture.cjs). SOURCE is an asset-provisioned SHERP-AI checkout. It may equal ROOT. It supplies the prepared driving and Reality+ files named in [server.cjs](project/server.cjs), the city snapshot at `.local-db/estate-city.sqlite`, and installed Python environments for Depth Anything 3, CV Scan, ThermalPredict and GeoData Engine. Follow the individual product setup instructions and provision their checkpoints before recording. Set JAVA_HOME for Java 17. Use a fresh CACHE.

The tracked dashcam take used the separate GeoVideo preview worker near revision `a3190ff`. GEOVIDEO points directly at its `products/vision/geo-video` directory with installed OpenCV Zoo weights. This preview is an external dependency of a new take. The original observations are already in the local cache. Never reuse old track coordinates on a different recording.

```sh
export ROOT=/path/to/isolated/SHERP-AI
export SOURCE=/path/to/provisioned/SHERP-AI
export GEOVIDEO=/path/to/preview/SHERP-AI/products/vision/geo-video
export CACHE="$PWD/cache/new-take"
mkdir -p "$CACHE"
(cd "$ROOT" && npm ci && node apps/web/scripts/prepare-map.mjs && npx playwright install chromium)

curl -fLsS 'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/august/world.topo.200408.3x5400x2700.jpg' -o "$CACHE/earth.jpg"
curl -fLsS 'https://api.climatetrace.org/v7/sources?year=2024&gas=co2e_100yr&gadmId=USA.23_1&limit=1000&offset=0' -o "$CACHE/michigan.json"
curl -fLsS 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx' -o "$CACHE/kokoro.onnx"
curl -fLsS 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin' -o "$CACHE/voices.bin"
node project/server.cjs
```

The last command serves only 127.0.0.1 on port 3576 using temporary local credentials and a separate accounts database. In a second terminal with the same variables, Python environment and FFmpeg path, run the following from the film directory.

```sh
(cd project && bash record.sh)
python project/produce.py voice campaign-voice mix draft
python project/produce.py frames exports board verify
```

Stop the local server after recording. Keep the temporary password, database and cache private. Individual candidate turns can be sampled with `TURN=27 node project/capture.cjs drive draft` in a separate scratch cache. The selected full-resolution turn is take 19. Source imagery, web tiles, model runtime versions, GPU output, the property selection and emissions results can drift. Recheck vehicle geometry, dates, counts, labels and track identity before publishing a new recording. The hashes identify this release only.

## Optional Wan component test

The production edit does not depend on this experiment. [wan_check.py](project/wan_check.py) uses the ThermalPredict Python environment with torch 2.15.0 and diffusers 0.43.0. It runs an FP16 CPU autoencoder round trip over nine frames at 224 × 128 with three CPU threads. Set CACHE to the populated take and WAN_VAE to the existing local `vae` directory for Wan2.2-TI2V-5B-Diffusers (snapshot b8fff7315c768468a5333511427288870b2e9635). Run `HF_HUB_OFFLINE=1 "$SOURCE/products/climate/thermalpredict-ai/.venv/bin/python" project/wan_check.py` when enough memory is free. A completed test writes wan-vae.json and a side-by-side frame strip to CACHE. It measures reconstruction only.
