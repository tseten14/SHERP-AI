# MapDiff evaluation

## Current fine-tuned model

[MapDiff_AI.ipynb](../products/mapping/mapdiff-ai/MapDiff_AI.ipynb) produced `mapdiff-geometry-v2-f0c645770ea6`. The [release report](../products/mapping/mapdiff-ai/release/metrics.json) includes the complete learning curves, hashes and individual errors. A second CPU run reproduced the weights, stage histories and evaluation metrics. The selected base checkpoint was epoch 24. After adding rigid shifts to training, validation cross-entropy on the expanded Detroit set fell from 0.07018 at epoch zero to 0.00206 at epoch 64.

| Held-out evaluation | Candidates | Distance rule | Base accuracy | Fine-tuned accuracy |
| --- | ---: | ---: | ---: | ---: |
| Mixed edits, Washington, D.C. and Palo Alto | 5,068 | 97.45% | 99.66% | 99.94% |
| Rigid translations of the same source features | 2,534 | 100% | 92.90% | 99.96% |
| Reconstructed crosswalk events, separate D.C. logs | 175 | 100% | — | 100% |

The mixed test gave macro F1 of 0.9994. Three modified lane boundaries were classified as unchanged. The translation test missed one shift. A simple presence and Hausdorff distance rule with a 0.80 m validation-selected threshold perfectly separates the deliberately distinct translation ranges. These tests supply correspondences and controlled noise. They do not measure performance on unregistered field surveys.

The event replay includes six additions, 19 removals and 150 unchanged crossings. Observations are reconstructed from the annotations before geometric association. No modified examples or raw sensor detection are measured here. Confidence scores are uncalibrated. Review proposals against their source evidence before publication.

For the [training procedure](ML_TRAINING_GUIDE.md), use the current report’s 0.80 m rule when recomputing metrics. The earlier experiment below used a different validation set and threshold.

## Archive · original model before fine-tuning

Model `mapdiff-geometry-v1-c20e1ef29e6b` was trained on the local ARM64 CPU with PyTorch 2.12.0. The original sandboxed run used CPU. A second CPU training run reproduced the model version, training history and split metrics. The [training guide](ML_TRAINING_GUIDE.md) records the source manifest, city split, and commands. Reloading the saved checkpoint reproduced all recorded classification and geometry metrics.

### Controlled geometry classification

Sources are genuine TbV map features. The labels and observation errors come from controlled geometric perturbations. Each feature yields four test cases after its city and driving log have been assigned to a split. Each case supplies its geometry correspondence to the classifier. The baseline predicts added or removed from pair presence and uses a Hausdorff displacement threshold of 1.0 m for modified, selected from eight thresholds on the same validation split.

| Split | Logs | Candidates | Model accuracy | Model macro F1 | Baseline accuracy | Baseline macro F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Training | 36 | 12,676 | 99.74% | 0.9974 | 98.12% | 0.9812 |
| Validation | 8 | 3,840 | 99.69% | 0.9969 | 98.28% | 0.9828 |
| Held-out | 16 | 5,068 | 99.66% | 0.9966 | 97.79% | 0.9779 |

Held-out confusion matrix, with actual classes in rows and predictions in columns.

| Actual | Unchanged | Added | Removed | Modified |
| --- | ---: | ---: | ---: | ---: |
| Unchanged | 1,265 | 0 | 0 | 2 |
| Added | 0 | 1,267 | 0 | 0 |
| Removed | 0 | 0 | 1,267 | 0 |
| Modified | 15 | 0 | 0 | 1,252 |

| Held-out class | Precision | Recall | F1 | Classification IoU |
| --- | ---: | ---: | ---: | ---: |
| Unchanged | 0.9883 | 0.9984 | 0.9933 | 0.9867 |
| Added | 1.0000 | 1.0000 | 1.0000 | 1.0000 |
| Removed | 1.0000 | 1.0000 | 1.0000 | 1.0000 |
| Modified | 0.9984 | 0.9882 | 0.9933 | 0.9866 |

| Held-out binary change metric | Model | Baseline |
| --- | ---: | ---: |
| Precision | 99.95% | 98.60% |
| Recall | 99.61% | 98.45% |
| F1 | 0.9978 | 0.9853 |
| False-positive rate | 0.16% | 4.18% |
| False-negative rate | 0.39% | 1.55% |

For correctly classified changes, the model's mean centroid error was 0.319 m for added and 0.311 m for modified. Their mean geometry IoUs were 0.606 and 0.605. Lines are buffered by 0.4 m when calculating overlap. Controlled removals use the original geometry as the prediction and reference. Their zero centroid error and perfect IoU follow from that construction.

One correctly classified modified lane boundary from log `dnHmxALz44sIj625WeJp8rXobEPnOMZE__Autumn_2020` still had geometry IoU 0.082 under the controlled observation perturbation. Another modified lane boundary from log `S8wkHzOrin58iZNFtYK1xEuTPJwG87pk__Summer_2020` was classified unchanged. These cases show how a class score and geometry quality can diverge.

### Real crosswalk events with oracle vectors

The held-out WDC subset contains 13 official annotation logs with 6 added and 19 removed crosswalk events. A released lane event lacks an updated feature geometry and is excluded. The reconstructed observation imports each annotated addition as an observed polygon and removes overlapping map polygons at each annotated deletion. The other 150 crossings serve as assumed unchanged context. Some physical events appear in multiple logs.

Both the model and geometric baseline classified all 175 candidates correctly after geometric association. There were no modified-crosswalk labels. Removed geometry comes from the original HD-map polygon. Across 19 removals the centroid error against the independent annotation averaged **0.266 m** and polygon IoU averaged **0.686**. A removal in log `EP9PjbeBPfKRiTfbvKhzzyzjh8KoHDxE__Summer_2020` achieved IoU 0.851. The lowest IoU was 0.449 for log `WY0cVNmhg7LtAs5Eny78Csltv2tbjdsd__Winter_2021`. Imported addition polygons supply their own positions, so addition localization is excluded from this score.

The oracle measures event handling with supplied vector evidence. Raw camera or LiDAR detection, observation vector extraction, representative field accuracy, and end-to-end survey localization remain unmeasured. Precision and recall on controlled balanced classes should be interpreted in terms of the documented edit and noise distributions.

### Training curve and timing

| Epoch | Training loss | Validation loss |
| --- | ---: | ---: |
| 1 | 0.7706 | 0.7641 |
| 6 | 0.0295 | 0.0274 |
| 12 | 0.0173 | 0.0173 |
| 18 | 0.0138 | 0.0131 |
| 24 | 0.0111 | 0.0104 |

The validation loss selected epoch 24. On this run controlled data generation took 0.54 s and training took 0.49 s. Warm CPU model scoring averaged 0.021 ms for 128 prepared vectors across 50 calls. This timing covers tensor batching, model execution, and softmax in-process. Geometry preparation, upstream requests, and staging take separate time.

With local Metal access enabled, the same 24-epoch experiment completed on the Apple M5 Pro using `--device mps`. MPS produced checkpoint `mapdiff-geometry-v1-f218b5d5aa64`, the same controlled held-out confusion matrix and macro F1 (0.9966), and 175/175 on the held-out crosswalk oracle. Training took 3.34 seconds. The published evaluation tables above use the reproducible CPU checkpoint.
