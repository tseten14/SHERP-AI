# ThermalPredict AI benchmark

**Keep the new model opt-in for noncommercial research.** On 745 held-out daytime SegFly frames, the spatial model reduced RMSE by 13.6% and MAE by 7.9% against the installed fold and refiner. This missed the target of a 25–40% error reduction. Bias moved closer to zero and median end-to-end prediction latency was about half the original in one run. Metal driver allocations increased substantially. The timing is hardware- and load-dependent.

Three limits matter for deployment.

- **Detail and hotspots.** The model agrees better with observed local contrasts than the old fold, but agreement is still very weak. The reduced-input ablation scored slightly better on RMSE and contrast than 640 px. The 640 px version had a small hotspot IoU advantage. The study does not establish increased effective thermal resolution. No sharpening or synthesized high-resolution truth was used.
- **Reliability.** Hotspot overlap rose on the test flight but fell from 0.083 to 0.064 on validation. The largest road and roof improvements coexist with worse errors over trees, construction and the darkest intensity band. The model compresses extremes. Average signed error in the brightest quarter of the scale is −105.28. Do not rely on it to identify a hazardous hotspot.
- **Transfer.** The estimated 90% intervals covered 83.1% of held-out pixels despite a mean radius of 78 intensity units. Most test frames triggered a distribution warning. On Ann Arbor IronRed images, applying the WhiteHot model directly raised RMSE from 47.44 to 53.84. A follow-up camera-specific experiment is reported separately below.

## Held-out SegFly scene 09

| Evaluation | Original | Spatial | Change |
| --- | ---: | ---: | ---: |
| Training pool | 418 paired, run capped at 160 | 5,160 paired | +1,134% vs 418 |
| Training coverage | 1 Michigan corridor | 2 Bavarian sites | 1 additional site, region changed |
| Learned field on 640 × 512 upload | 256 × 205 | 640 × 512 | 6.24× grid cells |
| Observed reference | 640 × 512 | 640 × 512 | unchanged |
| RMSE | 66.515 | 57.494 | -13.6% |
| MAE | 52.081 | 47.960 | -7.9% |
| R² | -0.101 | 0.177 | +0.278 |
| Mean signed error | -26.641 | 2.344 | +28.985 |
| 90th percentile frame RMSE | 78.340 | 65.209 | -16.8% |
| Four-pixel contrast agreement | 0.008 | 0.017 | +0.009 |
| Hotspot intersection over union | 0.070 | 0.102 | +0.033 |
| Warm median (ms) | 67.7 | 33.5 | -50.5% |
| Warm p95 (ms) | 81.4 | 46.0 | -43.5% |
| Peak process RSS (MiB) | 442.4 | 374.4 | -15.4% |
| Metal driver at end (MiB) | 146.8 | 1098.7 | +648.6% |

Errors and interval widths use intensity units. R² pools pixels across frames. Bias is prediction minus observation. Contrast agreement is the cosine similarity of signed horizontal and vertical differences four pixels apart. Hotspots use the brightest decile within each image, including ties. We pool the intersection and union over all frames. A flat prediction has no localized hotspot. These metrics do not imply a temperature threshold.

![Fixed-scale registered thermal views, model predictions, residuals and interval radii](spatial-comparison.jpg)

The first, middle and last frames in evaluation order are shown with identical intensity scales. Residuals and radii saturate at ±100 and 125 for plotting only. The observations and adapted panels are credited to [Gross et al., SegFly](https://huggingface.co/datasets/markus-42/SegFly) under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

## Comparators and transfer

| Model | Validation RMSE | Test RMSE | Test MAE | Test R² | Contrast | Hotspot IoU | Ann Arbor RMSE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Training mean | 45.588 | 63.636 | 55.083 | -0.008 | — | 0.000 | 53.192 |
| RGB ridge | 47.252 | 58.530 | 47.774 | 0.148 | 0.004 | 0.082 | 55.521 |
| Original | 52.411 | 66.515 | 52.081 | -0.101 | 0.008 | 0.070 | 47.439 |
| Refit decoder head | 52.552 | 60.258 | 47.795 | 0.096 | 0.012 | 0.101 | 57.953 |
| Spatial at 256 | 44.113 | 57.197 | 47.562 | 0.186 | 0.022 | 0.101 | 53.335 |
| Spatial at 640 | 44.503 | 57.494 | 47.960 | 0.177 | 0.017 | 0.102 | 53.840 |

The 388-frame Ann Arbor comparison is a separate stress test. The original model may have seen some of these photographs during training. IronRed grayscale and WhiteHot have different intensity mappings. No pooled score or city-level causal conclusion follows.

### Geographic and surface errors on scene 09

| Subset | Pixels | Original RMSE | Spatial RMSE | Spatial bias |
| --- | ---: | ---: | ---: | ---: |
| 30m | 30,801,920 | 73.11 | 56.87 | -2.69 |
| 40m | 122,880,000 | 64.62 | 57.25 | +2.12 |
| 50m | 90,439,680 | 66.70 | 58.04 | +4.36 |
| Intensity 0–63 | 92,690,819 | 42.70 | 62.02 | +56.54 |
| Intensity 64–127 | 69,921,302 | 36.82 | 24.38 | +5.91 |
| Intensity 128–191 | 62,109,598 | 83.43 | 54.36 | -48.95 |
| Intensity 192–255 | 19,399,881 | 140.68 | 107.77 | -105.28 |
| 150 m buffer | 175,636,480 | 65.39 | 57.86 | +4.52 |
| building | 47,000,136 | 60.58 | 57.73 | +14.88 |
| construction | 1,894,501 | 40.17 | 48.96 | +30.91 |
| dirt | 4,875,506 | 54.06 | 50.98 | +20.45 |
| grass | 20,727,985 | 59.68 | 50.39 | +19.51 |
| gravel | 3,692,049 | 71.14 | 46.63 | -5.26 |
| obstacle | 25,569,024 | 68.82 | 71.90 | +31.61 |
| parking | 19,418,132 | 49.11 | 42.54 | +0.37 |
| road | 15,336,549 | 75.07 | 66.85 | -54.97 |
| roof | 69,201,670 | 78.32 | 56.50 | -15.82 |
| tree | 1,709,659 | 32.05 | 60.04 | +51.96 |
| truck | 236,869 | 49.20 | 52.41 | +15.77 |
| vegetation | 10,574,502 | 65.65 | 60.84 | +8.80 |
| vehicle | 3,607,730 | 86.82 | 84.81 | -36.61 |
| walkway | 17,878,408 | 47.54 | 47.39 | +20.34 |

Labels are projected semantic annotations with possible errors. Small categories can be dominated by a single object and repeated views. Subsets overlap across altitude, intensity, geography and surface classes.

### Interval reliability

| Split | Within estimated 90% interval | Mean radius | RGB warning frames |
| --- | ---: | ---: | ---: |
| Validation | 90.5% | 74.4 | 228 / 357 |
| Test | 83.1% | 78.0 | 673 / 745 |
| Ann Arbor | 87.4% | 77.9 | 90 / 388 |

## What the experiment measures

Each model receives the same RGB field of view. All quality scores use the 640 × 512 observed grayscale thermal preview and the raw rounded prediction in 0–255 intensity units. The original model uses its existing letterbox, fold, refiner and inverse crop. The spatial model predicts directly at that grid. Scoring ignores the app's display colormap. The camera's original preview palette still affects the target.

### Sampling and separation

The 145 pinned Parquet shards yielded 6,799 candidates. An exact duplicate in shard 400 at index 10 was excluded. The 6,798 remaining views include overlapping flight strips, so counts refer to images and overstate the number of independent samples. Locations below are approximate camera centres. Camera time is EXIF local time.

| SegFly scene | Date in 2025 | Centre | 30 / 40 / 50 m altitude counts | Use |
| --- | --- | --- | --- | --- |
| 03 | March 28 | 48.7633 N, 11.4431 E | 658 / 564 / 796 | 2,018 train |
| 05 | August 22 | 48.8407 N, 11.3488 E | 1,081 / 1,601 / 460 | 3,142 train |
| 04 | April 23 | 48.7537 N, 11.4796 E | 329 / 282 / 282 | 357 western validation, 357 eastern calibration, 179 unused |
| 09 | April 28 | 48.7508 N, 11.4783 E | 94 / 375 / 276 | 745 test only |

The nearest training camera centre is about 2.73 km from a test centre. Scene 04 and scene 09 are closer, with a minimum of about 53 m. A sensitivity check restricts evaluation to the 536 test centres over 150 m from every scene 04 centre. Camera-centre separation does not prove footprint disjointness. The validation and calibration partitions use longitude percentiles 40 and 60 with a gap of about 35 m. Their shared flight conditions can make calibration appear more transferable than it is.

The split tests a new site and date in Bavaria. Some training dates are later than the test, appropriate for single-image reconstruction. There is no prospective forecast evaluation. Weather, night, rare heat events and entire unseen metropolitan regions are unverified. The separate Ann Arbor audit changes geography, year, season, alignment and palette simultaneously.

### Candidate selection

The existing U-Net serves as the untouched baseline. A second version freezes the original network and refits the final intensity projection on its 32-channel decoder features. The comparison also includes a constant training mean and per-pixel RGB ridge regression. Both regressions accumulate sufficient statistics every eight pixels on the unpadded training grid with a slope penalty of 0.0001 times the sample count. None of these models uses held-out thermal labels at prediction.

The compact encoder uses group normalization and SiLU activations. It fuses 16, 24 and 32-channel paths at strides 2, 4 and 8 with full-grid RGB. One head predicts intensity and another learns the local magnitude of the detached residual. This design can use both surface texture and wider contextual cues. The spatial comparisons include the same selected model with its input reduced to 256 × 205 and predictions restored to 640 × 512. Only a gain against actual image structure supports claims about detail. No additional physical resolution is claimed.

Development trials first tested joint site and date transfer in both directions. Each trained on 658 frames from one site and evaluated every eighth frame at the other, using the fixed subsets in `cv.py`. The table gives the lowest development RMSE over five epochs. These are tuning results.

| Fit → validation | RGB | + normalized excess green | + green, gradient loss and lower learning rate |
| --- | ---: | ---: | ---: |
| March (scene 03) → August (scene 05) | 42.09 | 41.99 | 42.52 |
| August (scene 05) → March (scene 03) | 43.38 | 43.37 | 43.08 |

The full experiment uses seed 2415 and one random 128 × 128 crop per training image per epoch with paired flips and quarter turns. The same crops are reused across candidates. AdamW uses batch 16, weight decay 0.001 and gradient norm clipping at 1. The loss combines MSE, 0.15 × MAE and 0.1 × error-head MSE. The last variant also weights horizontal and vertical gradient errors at 0.15 each. Learning rates are 0.002 for RGB and green, 0.001 for the gradient variant. Early stopping uses two non-improving epochs, up to six epochs. Selection uses pooled validation RMSE every third western frame. The calibration multiplier is the empirical 90th percentile of absolute error divided by predicted error scale, sampled every eight pixels on the eastern partition. Bounds on the six RGB summary statistics use the 0.5th and 99.5th percentiles from every fourth training frame.

True NDVI, spectral indices, heights, surface temperatures and weather were unavailable to the deployed RGB path. Normalized excess green is a visible-color feature, not NDVI. The two-site results do not show a consistent advantage from gradient loss. A different combination of loss and learning rate is confounded in that trial. The study prioritizes spatial convolutions and transfer from the actual checkpoint over image generators that can synthesize plausible unobserved textures, pointwise trees without spatial context, or temporal models without histories.

### Full training results

| Candidate | Epochs completed | Best epoch | Selection RMSE |
| --- | ---: | ---: | ---: |
| rgb | 5 | 3 | 44.632 |
| green | 6 | 4 | 44.757 |
| edges | 5 | 3 | 44.561 |

### Exploratory Ann Arbor adaptation

The direct WhiteHot transfer regressed. Using the same architecture, we trained two separate IronRed candidates on 212 western frames, one from scratch and one initialized from the SegFly winner. Final selection used 41 validation frames. A further 23 calibrated the interval. Of the original 418 pairs, 30 were reserved for field-of-view fitting, 65 fell in exclusion bands and 47 were evaluated at the eastern end. Training centres are at least 190 m west of those 47 centres. The 47 already contributed to the 388-frame transfer audit, so this is exploratory evidence only. The original model may have seen them. Do not interpret this as a second independent city test.

Both trials used the gradient configuration, up to 24 epochs and patience five. Transfer used half the learning rate. Both stopped after six epochs. The scratch model won by a narrow margin on validation, 43.955 versus 43.994, both at epoch one. Its east-end scores follow.

| Metric | Original | IronRed at 256 | IronRed at 640 |
| --- | ---: | ---: | ---: |
| RMSE | 41.868 | 41.918 | 41.307 |
| MAE | 31.170 | 31.596 | 31.302 |
| R² | 0.107 | 0.104 | 0.130 |
| Bias | −2.765 | −10.071 | −8.251 |
| Four-pixel contrast agreement | 0.050 | 0.103 | 0.138 |
| Hotspot IoU | 0.120 | 0.132 | 0.149 |

The native grid helped local structure on this small subset, unlike the primary holdout. Error magnitude improved only marginally by RMSE, while MAE, bias and 90th percentile frame RMSE worsened. Estimated intervals covered 92.5% of pixels with a mean radius of 74.84. The private images, local maps and weights stay outside Git. A new flight with independently verified camera registration is needed before choosing a replacement.

### Follow-up experiments

On the full western validation split, the equal mean of the three trained networks yielded 44.51 RMSE, versus 44.50 for the selected model. Averaging 160, 320 and 640 px passes achieved 44.17, slightly worse than the 256 px pass at 44.11. The extra computation did not earn a clear advantage. The comparison is exploratory. No test labels were used to fit, select or recalibrate a replacement. The 640 px checkpoint remains available to study the original native-grid hypothesis and the tradeoff with hotspot localization.

### Reproducibility

The selected network is the third epoch of the gradient trial. Its interval multiplier is 2.0803. Checksums for both original files, the dataset manifest and the new checkpoint are included in the results file. The original API baseline is the code at `0bdf29c` with local fold 0 and its refiner. The final API was also checked headlessly with a real aligned reference, including PSNR, SSIM, LPIPS, peak inspection, interval view, PNG downloads and mobile width.

Each timing uses a fresh process, four warm-ups and twenty calls with the same 640 × 512 RGB PNG from the first test pair on Apple M5 Pro, 24 GB, PyTorch 2.15.0 and MPS. This includes base64, raster rendering, PNG encoding and the extra interval output for the spatial model. It excludes transport, model startup, reference metrics and browser work. Peak process RSS and end-of-run Metal driver allocations are separate measures that can overlap. Concurrent workloads affect both latency and memory.

[Training and reproduction](spatial-training.md) · [Raw metrics and configurations](spatial-results.json)
