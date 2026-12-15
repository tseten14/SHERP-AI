# GeoVideo evaluation, 15 December 2026

Historical Phase 1 report. See [Phase 2 results and current limits](PHASE2.md) for the trained models, moving footage and telemetry work.

## What the numbers mean

The only photographic test is a 30-frame digital zoom made from [On coming traffic on highway](https://commons.wikimedia.org/wiki/File:On_coming_traffic_on_highway.jpg) by Steve Hillebrand, U.S. Fish and Wildlife Service, public domain. The test uses 840 × 638 pixels, H.264, a 90 kHz clock, nominal 10 fps, an extra 50 ms gap after frame 10, last presentation at 2.95 s and playback duration 3.05 s. Two manually marked boxes, a pickup labeled truck and a distant passenger vehicle labeled car, move with the known transform. See [benchmark.py](benchmark.py) for labels and SHA-256 pins.

These 60 correlated labels test scaling, timing and identity consistency. There is only one example of each class. Results cannot establish accuracy on real driving footage, independent journeys, other classes or night scenes. The pickup sometimes changes predicted class between truck and car. A new ID can follow a class change. There is no human identity inference.

| Provider | Frame step | TP / FP / FN | Precision | Recall | AP50 truck / car | mAP50 | IDF1 | ID switches | Detector fps | Peak MiB |
|---|---:|---|---:|---:|---|---:|---:|---:|---:|---:|
| CPU float | 1 | 46 / 18 / 14 | .719 | .767 | .535 / .682 | .608 | .694 | 1 | 103.64 | 260.62 |
| CPU float | 3 | 17 / 3 / 3 | .850 | .850 | .693 / .769 | .731 | .750 | 1 | 99.18 | 261.39 |
| CPU INT8 | 1 | 53 / 31 / 7 | .631 | .883 | 1.000 / .762 | .881 | .736 | 0 | 81.54 | 250.72 |
| CPU INT8 | 3 | 18 / 9 / 2 | .667 | .900 | 1.000 / .802 | .901 | .766 | 0 | 81.10 | 254.47 |
| Core ML + CPU | 1 | 46 / 18 / 14 | .719 | .767 | .535 / .682 | .608 | .694 | 1 | 28.73 | 383.06 |
| Core ML + CPU | 3 | 17 / 3 / 3 | .850 | .850 | .693 / .769 | .731 | .750 | 1 | 34.51 | 391.33 |

Each provider ran in a fresh process. Step 3 followed step 1 in the same process and scores only ten sampled frames. A gap can hide a short event. The shipping path processes every frame. CPU float had the fastest isolated detector and fewer false positives than INT8 here. INT8 had better recall and AP50. Keep both under review on real data. Core ML profiling recorded both providers, so device-only execution cannot be inferred. The Core ML profiling overhead is included.

Metrics score tracker outputs at a 0.35 new-track threshold and 0.17 continuation floor. The player can additionally hide weak matches. Per-frame matching requires the correct class and IoU ≥ 0.5. AP50 uses 101 interpolated recall points over the retained predictions, averaged across the two labeled classes only. Micro precision counts all unmatched predictions. IDF1 uses the maximum match count per ground-truth class, valid only because each class has one ground-truth track and predicted IDs are class-specific. ID switches compare successive matched IDs even after a gap. No HOTA or COCO-style AP across multiple IoU thresholds was measured.

## Time and space

- A final in-process default analysis including both H.264 encodes, detection, flow, tracking, redaction, lanes, appearance mask and JSON took **1.048 s for 30 frames**, about **28.6 processed fps**. Peak process RSS was 358.41 MiB. An earlier run took 1.245 s with 369.11 MiB. The separate headless player run observed 2.38 s including child startup, about 12.6 fps. These short single-machine runs exclude upload and queue wait. Playback follows media time, independent of processing speed.
- Detector fps covers preprocessing, inference and postprocessing only. Peak RSS is the process high-water mark including libraries, clip construction and any earlier passes. It is not GPU allocation. The alternative providers replace an initial CPU model. Concurrent development and headless web tests affect timing.
- Nine additional 12-frame generated clips exercise road analysis on urban, night, rain, curve, partial occlusion, dense traffic, intersection, pedestrian crossing and bicycle sketches. The curve fixture matched 288/288 sampled boundary points within 5 horizontal pixels at 512 × 288. Mean surface IoU was 0.92555 against the known roadway polygon. This is an easy synthetic regression test. The remaining clips are decode and road-analysis smoke tests. They do not validate object classes, weather or traffic events.
- The isolated VideoToolbox test forbade software fallback, reported hardware decoding on all 30 H.264 frames and matched the software timestamps. The service uses software decoding pending a larger codec, rotation and failure-recovery comparison.

## Repeat locally

After [setup](README.md), from this directory use the following commands. Only the optional INT8 evaluation requires the extra 1.03 MB model. The player test expects the generated highway clip and a running service. Run Core ML only on a compatible Mac.

```sh
source .venv/bin/activate
python -m pytest -q
ruff check .
curl -fLsS -A 'SherpAI GeoVideo evaluation/1.0 (local computer vision research)' https://upload.wikimedia.org/wikipedia/commons/2/25/On_coming_traffic_on_highway.jpg -o /tmp/geov-road.jpg
python benchmark.py /tmp/geov-road.jpg --save /tmp/geov-samples
python benchmark.py /tmp/geov-road.jpg --variant cpu
python benchmark.py /tmp/geov-road.jpg --variant coreml
curl -fLsS https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/object_detection_nanodet/object_detection_nanodet_2022nov_int8.onnx -o /tmp/geov-int8.onnx
python benchmark.py /tmp/geov-road.jpg --variant int8 --quant /tmp/geov-int8.onnx
node tests/player.mjs /tmp/geov-samples/highway.mp4
```

On this checkout the baseline production build and 29 Node tests passed. With GeoVideo registered, lint, typecheck, production build, all 29 Node tests, the account-outage test and the 2,075-control crossing check passed. The full headless SherpAI suite ran with one worker and a temporary port change from 3001 to 3916. It passed 331 tests and skipped 11 gated tests requiring the Mapping fixtures or local satellite gateway. An authenticated headless check opened the GeoVideo iframe. The standalone player passed the mobile width check, upload, playback, timestamp seek, frame steps, mode switch, layer controls and deletion. Eleven Python tests passed, including a QuickTime MOV rotation and location check plus cancellation, retry, paging and range responses.
