# SherpAI GeoVision v1 • Phase 2 research report

15 December 2026 · Local retrospective review · Apple M5 Pro, 24 GiB unified memory, macOS 26.7.3

**Decision. Keep NanoDet as the default.** The custom network learned the generated domain, then missed 28 of 29 labeled cars at the tracking operating point on the real drive. The separate pavement experiment failed on potholes. Neither model is ready for reliance on public roads. No automatic safety action, legal finding or map edit follows from any result.

## Reproduction and provenance

Start from [local setup](README.md) and use a clean `products/vision/geo-video` directory with ignored storage available. The pinned CPU inference stack does not need PyTorch. Training needs the additional ML requirements. Review the [data register](DATASETS.md) first. The Kranj and RDD commands make network requests, all other work uses local data after setup.

```sh
uv pip install -r requirements-ml.txt
source .venv/bin/activate
unset PYTORCH_ENABLE_MPS_FALLBACK
python -m vision.train shared --device mps
python -m vision.train specialists --device mps --separate
python -m vision.export shared specialists
python -m vision.kranj
python -m vision.evaluate nano
python -m vision.evaluate geovision
python -m vision.diagnostics
python -m vision.replay open-source
python -m vision.replay geovision
python -m vision.rdd
python -m vision.damage_train --device mps
ruff check .
ruff format --check .
python -m pytest -q
```

Use `--device cpu` explicitly on machines without validated MPS. No transparent fallback. FP32 was used for every reported fit. Optional bfloat16 autocast is unbenchmarked. Run one fit at a time. Use smaller batches and gradient accumulation if needed. Training memory includes in-memory split tensors, optimizer and activations. Unified-memory high water during fit was not measured.

* **Architecture and ownership.** [GeoVision](vision/network.py) is original PyTorch code. Two random initializations, no pretrained backbone, all parameters unfrozen. A 3-channel BGR input in [0,1] feeds a convolutional pyramid. Strides 8 and 16 fuse for anchor-free center prediction. A cell represents one center. Collisions can overwrite targets. Focal objectness, class cross entropy, smooth L1 center and log size regression train the detector. Skip connections decode 96 × 56 semantic, lane and relative maps. Weighted pixel cross entropy, masked absolute error and multilabel BCE supervise those heads and pooled conditions. The specialist version gives detection a separate encoder. Other heads remain shared.
* **Training.** [Configuration and digests](reports/manifest.json), [shared history](reports/shared.json), [specialist history](reports/specialists.json). PyTorch 2.15.0 on MPS, seed 487, batch 24, AdamW, initial LR 0.003, cosine decay over 24 epochs, global gradient clip 5, patience 6. Deterministic epoch shuffle and brightness augmentation. Loss weights in order are 1, 1.5, 2, 2, 1. One seed per design. MPS and library revisions may affect numerical repeatability. No model selection using the held-out or shifted splits.
* **Lifecycle.** Each local run has config, curve, best.safetensors, latest.pt and exported model.onnx under `lab/<run>/`. Keep trusted checkpoints only. Use `--resume` with identical options and data after an interrupted run. The original two recorded runs predate target hashing. Their config data digests cover images only. The updated resume check includes targets, shapes and dtypes and rejects legacy resume files. Their best weights still load. Export checks FP32 ONNX parity against 20 validation samples with absolute tolerance 0.001 and records checksums. `lab/release.json` selects a run, and the provider verifies graph bytes before opening it. Keep this manifest trusted. Restore a prior local manifest plus its matching artifacts for rollback or select Open-source CV immediately. Checkpoints and datasets stay outside Git.
* **Transfer.** For reviewed, compatible GeoVision weights use e.g. `python -m vision.train adapted --dataset lab/reviewed/data.jsonl --encoder shared --encoder-license own --freeze-encoder --device mps`. This initializes matching pyramids and trains new heads. The option freezes parameters and batch normalization statistics. Omit it to adapt all layers. This path has a small automated test. No transfer run is counted in the results. The unchanged third-party NanoDet and YuNet weights are [documented separately](MODELS.md). Fine-tuning third-party detectors, distillation and learned temporal models remain unimplemented.
* **Baseline preflight.** The 11 existing product tests and playback smoke passed. Repeating the [Phase 1 photographic zoom](BENCHMARKS.md) yielded 0.608 mAP50, 0.694 IDF1, 101.13 detector fps, 260.53 MiB peak RSS and a separate 1.26 s worker run for 30 frames. This fixture checks regressions. The moving drive below tests transfer.

## Architecture decision

![Training and validation loss by epoch](reports/curves.svg)

| Encoder layout | Parameters | Best epoch / run | Seconds in epochs | Weighted validation loss | Checkpoint bytes | CPU PyTorch / MPS / ONNX ms |
|---|---:|---:|---:|---:|---:|---:|
| Shared | 107,475 | 13 / 19 | 55.63 | 1.9101 | 439,012 | 3.34 / 1.95 / 1.30 |
| Separate detection | 165,087 | 17 / 23 | 46.44 | 1.7179 | 675,364 | 3.69 / 4.23 / 1.50 |

The smallest checkpoint within 5% of minimum composite validation loss wins. Only the separate detector qualifies. [Post-selection validation](reports/diagnostics.json) shows the tradeoff. Shared scored higher in detection AP50 (0.629 vs 0.616), semantic mIoU (0.772 vs 0.767) and lane IoU (0.409 vs 0.395). Separate improved condition bit accuracy (0.990 vs 0.916) and proximity MAE (0.017 vs 0.023). This suggests competing objectives. It does not isolate negative transfer or establish a universal winner.

The selected ONNX file is 673,918 bytes. Peak export process RSS was 365.4 MiB for the combined session, so separate model memory differences cannot be inferred. Timings are 30 batch-one calls after three warmups. MPS synchronization is included. Maximum observed absolute ONNX differences were 1.43e−5 and 1.91e−5. MPS differences on the timed example were 7.63e−6 and 1.24e−5. Two-thread CPU ONNX was fastest here. Retain FP32. Prior Core ML and INT8 baseline tradeoffs appear in [Phase 1](BENCHMARKS.md). No custom INT8, Core ML or accelerator parity claim.

## Held-out comparison

[Open-source results](reports/nano.json) and [GeoVision results](reports/geovision.json) include class precision, recall, AP, small-object recall, timings and process RSS. Both use identical input pixels per split, native internal model resolutions and the same scoring rules. AP uses raw proposals at a 0.17 score floor, greedy class matching, 101 recall levels and ten IoU cutoffs. This is a local approximation. Precision, recall and ID statistics use a 0.35 new-track threshold with lower-score continuation. IDF1 uses a global identity assignment over matched observations. Zero switches with poor recall is uninformative.

| Split | Provider | AP50 | AP50–95 | IDF1 | Switches | Small recall | Lane IoU | Surface IoU |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Generated, 120 | Open-source | .246 | .166 | .197 | 0 | .190 | .265 | .300 |
| Generated, 120 | GeoVision | .552 | .314 | .709 | 0 | .549 | .437 | .896 |
| Shifted, 120 | Open-source | .067 | .045 | .051 | 0 | .034 | .157 | .244 |
| Shifted, 120 | GeoVision | .497 | .262 | .620 | 3 | .515 | .408 | .869 |
| Kranj, 15 | Open-source | .617 | .255 | .556 | 3 | .500 | — | — |
| Kranj, 15 | GeoVision | .020 | .002 | .044 | 0 | .000 | — | — |

Kranj is a single-class, limited-region evaluation. Tracked car precision/recall were .720/.621 versus .063/.034. The reported small cutoff is under 1,024 source pixels of area. The sampled-frame evaluator resets state across windows and uses unmasked flow for both trackers. The continuous worker uses dynamic-region exclusion. Detection latency on sampled real frames averaged 10.53 ms and 1.57 ms respectively. These 15 correlated frames cannot support a general accuracy claim.

Lane IoU rasterizes predicted polylines three pixels wide. Surface IoU compares filled polygons with generated visible road. Six-way semantic mIoU was .756 on test and .671 on shift, pixel accuracy .974/.954 and exact Canny boundary IoU .257/.174. Thin features remain fragile. Relative closeness MAE was .017/.023 on a synthetic unit interval. Condition bit accuracy was .994/.934. The baseline lacks comparable dense maps. No measured metric-depth, real weather or real lane accuracy.

[Failure slices](reports/diagnostics.json) use raw recall at .35. GeoVision recovered 15% at night vs 71% in daytime, 63% in rain, 83% under glare, 75% with four or more actors and 50% of ten short person observations. It found all 15 small generated stop signs. Simplified silhouettes and repeated frames make those results optimistic. Small real vehicles nearly disappear after resizing. Occlusion, distant pedestrians, crowded intersections, motion blur, reflections and glare need independent real examples.

### Continuous worker and forecasts

[Replay](reports/replay.json) used the same hashed 640 × 360 MP4 with 157 frames, 5.2 seconds between first and last presentations. Separate fresh processes called the worker with default privacy, every frame, both MP4 encoders and structured exports. Timer starts after preparing and probing the clip. Process peaks include clip preparation. Measurements are single runs under concurrent headless test load.

| Provider | Primary inference fps | Worker fps | Worker seconds | Process peak MiB | Matched forecasts / eligible | ADE / FDE pixels |
|---|---:|---:|---:|---:|---:|---:|
| Open-source | 54.85 | 16.99 | 9.24 | 249.52 | 5 / 21 | 41.15 / 59.45 |
| GeoVision | 417.02 | 23.70 | 6.62 | 243.12 | 0 / 21 | unavailable |

Primary inference excludes extra privacy inference, dense decoding and output. The custom pipeline still runs NanoDet for redaction. A constant-velocity fit predicts centers. Errors compare the same fit at 0.2 and 0.4 s, conditioned on a matched starting detection and future annotations. Fast lateral motion and perspective lead to large errors. No calibrated prediction interval, event precision/recall, or statistical significance can be inferred. The extra privacy pass and encoding explain why detector throughput is a poor predictor of total latency.

### Pavement specialist held back

[Training and class metrics](reports/pavement.json) and [sampling](DATASETS.md). A separate random 67,024-parameter pyramid trained all weights with positive-weighted BCE, seed 32, horizontal flips, batch 16, AdamW 0.002 and MPS. Seven epochs, 25.40 s, best epoch 2 chosen by Czech validation mean cell IoU, thresholds optimized per class. The 274,280-byte checkpoint exports to ONNX with maximum difference 6.2e−6. No runtime activation. Pothole recall was zero in both evaluation countries. Predictions appeared in 45/156 negative US images and 13/143 negative Chinese images. US longitudinal crack IoU was .094, transverse .020 and alligator .018. No per-confound labels distinguish repairs, puddles, tar, manholes, shadows, paint and reflections. False positives are too frequent to justify review markers. Require more diverse labels, higher resolution and an independent validation set before any promotion.

## Capability and acceptance register

| Status | Scope and evidence |
|---|---|
| Implemented and validated on bounded fixtures | Training, frozen encoder transfer and resume guards, split checks, conversion parity, paired evaluation, loading, coordinate transforms, timestamps, browser controls, privacy switches, deletion and local exports. See [tests](tests) and the linked reports. |
| Implemented but experimental | Eight-class detection, tracks, camera-compensated association, left/right visible lane runs, surface, crosswalk and vegetation masks, condition probabilities, proximity, appearance changes, visual departure, image forecasts, candidate events, GPX/CSV/RMC alignment, local matching, camera-site aggregation, authorized single-crop OCR. The pavement specialist is research-only. |
| Requires calibration or telemetry | Two-view pose, ground range, closing-path TTC, headway, aligned acceleration and yaw, location, segment matching and dated repeat surveys. Inputs alone do not guarantee accuracy. See [operator guide](README.md). |
| Waiting for representative labels | Real-road model promotion, animal classes for GeoVision, multi-lane topology and marking types, sidewalks, curbs, construction, faded paint, defects, damaged signs and guardrails, light states and vehicle orientation, exposure effects, calibrated uncertainty, event thresholds and real-world safety metrics. |
| Hardware constraints | CPU ONNX and MPS training worked. No CUDA path on this Mac. Other conversions, large dense flow, SLAM and heavy backbones were not validated here. |
| Not implemented | Third-party fine-tuning, proprietary embedded GPS tracks beyond file-level ISO 6709, distortion correction, world-coordinate trajectories, dense flow, SLAM, confirmed braking or collision, cut-ins, fault, legal or signal violations, missing-asset inference, accurate object geolocation, authoritative map updates, GeoPackage/GeoParquet, cabin analysis and identity recognition. |

The research prototype demonstrates the training and review workflow. Real-road generalization, dependable damage localization, calibrated motion and event accuracy remain open. Production acceptance is withheld.

## Verification record

On the isolated `feat/geo-video` branch based on Phase 1 `a3190ff`, the final local run passed 36 Python tests with the local weights present, both headless player tests, Ruff lint and formatting, the Apple Vision synthetic crop test, and checkpoint and report integrity checks. The macOS runtime warned that the OpenCV and PyAV wheels both load FFmpeg device classes. No decode failure was observed on these fixtures. FastAPI's test client also emitted an HTTPX deprecation warning.

The SherpAI production build, web lint and types, docs check, 29 Node tests, account-outage test and 2,075 crossing controls passed. The single-worker headless suite on temporary port 3916 had 329 passes, 11 skips and 2 failures on the first full run including its retries. Driving route playback timed out and passed an isolated rerun. Real Estate's shared property panel did not finish loading on reload in the first two runs and passed in isolation after a fresh production build. Combined coverage is 331 passing cases and 11 gated skips. These tests cover this branch. Newer upstream work has not been merged or tested together with it.

### Phase 2 implementation commits

```text
795a7d9 feat(geo-video): generate versioned drive-disjoint road labels and isolate training artifacts
ee1a99a feat(geo-video): train and compare SherpAI perception encoders and validate ONNX export
6341f97 feat(geo-video): run GeoVision on CPU and score paired synthetic and real drive frames
68283ca feat(geo-video): align local GPX, CSV and RMC sensors and aggregate matched camera sites
e8df959 feat(geo-video): estimate short trajectories, image motion, light patterns and conditional closing paths
f8e3804 feat(geo-video): integrate model capabilities, sensor uploads and private review exports
5f97197 feat(geo-video): expose provider selection, calibration, sensor controls and review layers
43111f6 fix(geo-video): retain sparse lane labels and hash targets when resuming training
501f866 feat(geo-video): gate two-view pose by parallax and evaluate forecasts on continuous footage
a64f2a7 feat(geo-video): train and quarantine a pavement specialist on country-disjoint RDD2022 samples
fde7093 feat(geo-video): derive pinhole and clock inputs and preserve dated survey evidence
e56b38b feat(geo-video): require plate opt-in and isolate authorized local crop OCR from exports
7eb40c0 test(geo-video): record paired worker timings and conditional forecast errors with default privacy
14cdae1 feat(geo-video): support reviewed encoder transfer, frozen weights and sparse instance targets
2f109c3 test(geo-video): compare validation task accuracy and stratify synthetic failures
5a8e73c style(geo-video): format validation diagnostics and annotate unused box edges
b0ec1b9 fix(geo-video): gate missing privacy weights and distinguish uncertainty from review status
```
