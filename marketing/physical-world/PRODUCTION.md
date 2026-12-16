# Production record · Homepage edit · 16 December 2026

The new two-minute cut uses the December 15 captures. The 15- and 30-second editions retain their original audio and picture. The two-minute version uses a locally synthesized American English voice. The performance blends four Kokoro presets and varies pace and emphasis by scene. It uses no cloned speaker or external voice service.

The route locator follows the globe camera and the animated route uses the aerial projection. The speed and distance readout uses the recorded vehicle states. Building proposals appear again on the heat pass using the same image coordinates and the second camera path. The heat legend now displays all 256 colors. The pauses around the stop and the return to the map leave room for tire sounds and a recurring three-note theme.


## What the camera saw

The launch film is built around SHERP-AI’s own Ann Arbor simulation. A headless Playwright session started the offline route, selected a lead-vehicle stop, drove the application clock and read frame buffers and telemetry. Camera and resolution controls existed only in the capture session. Explore and the property tour used their own renderers. A separate edit added typography, telemetry graphics, analytical reveals, sound and color. The montage changes time and viewpoint along one route.

| Material | Source and treatment | Interpretation |
| --- | --- | --- |
| Orbit | NASA Earth Observatory [Blue Marble, August 2004](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/august/world.topo.200408.3x5400x2700.jpg), textured Three.js sphere, lighting and animated procedural clouds | An editorial descent with a cloud transition to local orthophotography. |
| Explore and streets | SHERP-AI MapLibre canvas, city inventory, offline road graph, 2024 USDA NAIP, calculated 1,272 m trip | Plan to pitched 3D. The route is real product output. The moving dashes on the graph are illustrative. Traffic GeoAI routing tests passed, but a validated Predict AI Traffic forecast was unavailable for this take. |
| Driving | Prepared Reality+ scene, app vehicles, lead-stop scenario, driver and simulated perception views | A scripted encounter. The displayed gap is center separation. No on-road footage, autonomous braking validation or physical sensor measurements. |
| Roof detection | 1,024 px crop at (1100, 1300) of the capture NAIP mosaic, CV Scan satellite mode, SAM 3 | Aerial photography. Of 123 detections, 32 polygons met the 0.60 confidence cut. They remain proposals for review. |
| Vehicle tracking | GeoVideo preview worker, 192 frames from the driver camera, NanoDet 2022nov, confidence 0.20 | Car track 1 and lane candidates come from observations. The film identifies the simulated dashcam source. The preview worker lived in a separate development checkout. |
| Emissions | Emission Maps beacon renderer composed over Explore with the first 1,000 entries of [Climate TRACE’s 2024 Michigan CO₂e query](https://api.climatetrace.org/v7/sources?year=2024&gas=co2e_100yr&gadmId=USA.23_1&limit=1000&offset=0) | Estimated sources and aggregates. The page is a sample of the inventory. |
| Heat | ThermalPredict AI on the exact roof crop, fold_0_best_ft.pt and refiner_fold_0.pt, 256 grid, inferno, 1st–99th percentile display | Relative intensity. The model has no temperature calibration for this output. |
| Property | First city snapshot record, exterior camera, Front door and Enter building actions | The house and room are simulated. Interior details are illustrative. |
| Bridge inventory | GeoData Engine backend, Spark 4.1.2, FHWA 2025 practice copy | The web connector was unconfigured, so the edit plots real backend output. Of 96 rows, five were repaired and five duplicates removed, leaving 82 bridges and nine culverts with zero errors. No publication to a live map. |
| Brand and sound | Three diagonal gold strokes and two-tone wordmark from the site identity, Helvetica Neue, 20 new local voice takes, synthesized score, wind, passing traffic, tires, engine and final chime | Separate narration, score, foley and mix WAV files in the working cache. No stock music or paid generation service. |

World Simulation and the MapDiff model lab were also opened during review. This film tests selected workflows and makes no platform-wide readiness claim.

## Local trials

Apple M5 Pro · 24 GB unified memory. Timings below are individual runs on different workloads. They include initialization where measured by the production scripts. They cannot be compared as model rankings.

| Component | Test and selection |
| --- | --- |
| [Depth Anything 3 Base](https://huggingface.co/depth-anything/DA3-BASE) · Apache 2.0 | MPS, 336 px processing resolution, 39 calls including warm-up and boundary samples, 14.36 s elapsed. The relative-depth pass interpolates registered depth maps between sampled frames. |
| [SAM 3](https://huggingface.co/facebook/sam3) · SAM license | Product inference and load took 45.19 s on the aerial crop. The confidence filter keeps roof detail visible under the overlay. |
| [NanoDet](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_nanodet) · OpenCV Zoo | 18.90 s end to end for 8 s of video. Worker reported 71.9 inference fps. Lead ID 1 was present in 191 of 192 frames. |
| ThermalPredict and GeoData Engine | Heat inference with refiner took 4.18 s on MPS. The bridge process took 3.19 s. |
| [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) · Apache 2.0 | The original campaign used am_michael. The new full-length cut blends af_bella, af_heart, af_nicole and af_sarah. [Voice direction](project/home_voice.py) includes pronunciation for Munger and SHERP-AI, beat timing and 28 caption cues. |

## Video generation coverage

No text-to-video or image-to-video generation is represented as production footage. The requested full generative-model comparison remains incomplete. The main constraints were installed runtimes, license acceptance and available unified memory. The following links identify the upstream terms and technical references checked for the production. They do not constitute a commercial clearance for future model use.

- [LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5/blob/main/README.md) and [MLX port](https://huggingface.co/mlx-community/ltx-2.5-mlx) have community-license conditions. The full BF16 transformer alone would exceed local memory. No working quantized installation was available.
- [LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3) has its own community terms. The [Q4 GGUF](https://huggingface.co/TachyHealthResearch/ltx-2.3-22b-gguf) requires additional encoders and a compatible runtime. No end-to-end local stack was available.
- [MiniMax H3](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) has territory and usage terms. There was no installed inference stack. [HunyuanVideo 1.5](https://huggingface.co/tencent/HunyuanVideo-1.5) targets a CUDA setup and carries Tencent’s community terms.
- [Wan 2.2 TI2V 5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) · Apache 2.0. After the weights became available, a CPU-only autoencoder trial on nine 224 × 128 turn frames failed to complete within five minutes under high memory pressure. The trial was stopped. No reconstruction score, full generation benchmark or Wan footage resulted.
- [FLUX.1 schnell](https://huggingface.co/black-forest-labs/FLUX.1-schnell) lists Apache 2.0 and gated access. No terms or sharing requests were accepted. The storyboard uses actual frame extractions.
- [Phosphene MCP](https://github.com/mrbizarro/Phosphene/blob/main/docs/AGENT_TOOLS.md) requires its server and user-managed license acceptance. It was unavailable locally. The project’s own stdio MCP handled shot lookup, inventory, rendering, board extraction and verification. Camera direction and take selection were manual.
- The edit uses Three.js, OpenCV, Pillow and FFmpeg. Fixed simulation time steps supply the motion. No frame synthesis, neural enlargement, Resolve timeline or separate Remotion project is required.

## Review record

Tested lower-resolution drafts, then locked the capture viewport to prevent adaptive resolution changes. Compared multiple turn timings and camera positions. The 19-second simulation offset kept the car and junction in frame while another take passed behind foliage. Checked the side view, turning trajectory, stop, overhead transition, depth alignment, identification box and portrait reframe. The simulator retains simplified facades, trees and soft roof textures in the high pullback. This is a stylized reconstruction.

Reviewed draft and final frame sequences across the entire timeline, individual full-size frames, the full soundtrack in sections and short-cut samples. These were sampled visual reviews and repeated full decodes, without several uninterrupted real-time viewings. [Verification](project/verify.py) decodes every frame, checks timestamp continuity, duration, format, missing picture and audio levels, matches both embedded text and the homepage WebVTT to the SRT, then hashes each MP4. The longest near-identical run in either long export was two frame changes at the low-resolution test threshold. The [report](checks.json) is specific to these delivered files.

## Credits to carry with distribution

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. MapLibre, OpenFreeMap, OpenMapTiles, City of Ann Arbor, USDA NAIP 2024, FHWA National Bridge Inventory, NASA Earth Observatory and [Climate TRACE](https://climatetrace.org/) 2024 emissions estimates, adapted for display. See the [city data inventory](https://github.com/tseten14/SHERP-AI/blob/0bdf29c776e40990828ae9fde474e1f3be557142/apps/web/map-data/README.md), [imagery details](https://github.com/tseten14/SHERP-AI/blob/0bdf29c776e40990828ae9fde474e1f3be557142/apps/web/public/realworld/NAIP_2024.txt), [scene materials](https://github.com/tseten14/SHERP-AI/blob/0bdf29c776e40990828ae9fde474e1f3be557142/apps/web/public/realworld/REALITY_ASSETS.md) and [vehicle](https://github.com/tseten14/SHERP-AI/blob/0bdf29c776e40990828ae9fde474e1f3be557142/apps/web/public/map-models/LICENSE.md).

Campus facade atlas photographs of Angell Hall and Burton Memorial Tower by w_lemay, cropped, rectified and masked by SherpAI. The photographic portions retain [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/). [Original photographs and attribution](https://github.com/tseten14/SHERP-AI/blob/0bdf29c776e40990828ae9fde474e1f3be557142/apps/web/public/realworld/capture/campus-facades-license.txt). No endorsement is implied.
