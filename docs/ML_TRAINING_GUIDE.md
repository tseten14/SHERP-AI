# MapDiff training guide

MapDiff AI learns geometric change classification from Argoverse 2 Trust, but Verify (TbV) map vectors and controlled perturbations. Its inputs represent an existing map and the output of an upstream, georeferenced vector extractor. An independent annotation-based test covers real crosswalk additions and deletions conditional on a reconstructed vector observation.

## Dataset selection

| Dataset | Available evidence | Fit for MapDiff |
| --- | --- | --- |
| **Argoverse 2 TbV** | Per-log vector HD maps, calibrated ring cameras, LiDAR, ego poses, and released change polygons or endpoints for annotated events | Selected for vector training and a geographically held-out crosswalk test. The official guide lists 1,043 logs and 922 GB extracted |
| **Argoverse 2 Sensor** | HD maps and pose-aligned sensors from six cities, with 3D object annotations | Suitable for future vector extraction. TbV provides the dedicated change labels used here |
| **MUNO21** | Pre-change road graphs, later NAIP imagery, and post-change road graphs | Suitable for road-network updates at aerial-image scale. Its graphs and annotations do not cover the lane-boundary and crosswalk tasks in this model |

TbV data use CC BY-NC-SA 4.0. Argoverse distributes its dataset API under MIT. The official AWS bucket permits anonymous object downloads. The MUNO21 authors provide a public archive and identify NAIP and OpenStreetMap as inputs. Consult the dataset owners before incorporating additional assets into a release. [TbV user guide](https://argoverse.github.io/user-guide/datasets/map_change_detection.html) · [Argoverse 2 and data terms](https://www.argoverse.org/av2.html) · [AWS Open Data Registry](https://registry.opendata.aws/argoverse/) · [MUNO21](https://favyen.com/muno21/)

## Download and train

Open [MapDiff_AI.ipynb](../products/mapping/mapdiff-ai/MapDiff_AI.ipynb) to inspect the source split, training, fine-tuning, error analysis and a prediction after reloading the weights. The [web lab](MAPDIFF_AI.md#try-the-model) already includes the reviewed experiment.

For a new experiment, start at the repository root with Python 3.11 or newer and system `curl`. The following creates a separate notebook environment. The [local app launcher](DEPLOYMENT_GUIDE.md#use-the-integrated-local-launcher) uses the shared service environment in `products/mapping/geodata-engine/.venv`.

```bash
cd products/mapping/mapdiff-ai
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-notebook.txt pytest
python -m ipykernel install --user --name mapdiff --display-name "MapDiff AI"
```

Choose the **MapDiff AI** kernel in Jupyter or VS Code and run all cells. The first run downloads and verifies the subset. The notebook starts from a new network each time. To run the same experiment from the activated environment in `products/mapping/mapdiff-ai`, use the [dataset loader](../products/mapping/mapdiff-ai/mapdiff_ai/dataset.py), [trainer](../products/mapping/mapdiff-ai/mapdiff_ai/train.py) and [evaluator](../products/mapping/mapdiff-ai/mapdiff_ai/evaluate.py).

```bash
python -m mapdiff_ai.dataset
python -m mapdiff_ai.train --device cpu --output artifacts/experiment
python -m mapdiff_ai.evaluate artifacts/experiment/checkpoint.json --baseline-threshold 0.8
```

The manifest in `products/mapping/mapdiff-ai/data/tbv-subset-v1.json` pins 73 individual vector objects by key and SHA-256. The 16.0 MB map subset and 372 KB annotation file download into the ignored `data/tbv` directory. The annotation revision is `ff77e1cef9d383efb96f25a6dfaabf615c72d61b` in the dataset authors' repository. The CLI checks object integrity on import. [Official split source](https://github.com/johnwlambert/tbv/blob/ff77e1cef9d383efb96f25a6dfaabf615c72d61b/tbv/splits.py) · [Official annotation file](https://github.com/johnwlambert/tbv/blob/ff77e1cef9d383efb96f25a6dfaabf615c72d61b/labeled_data/tbv_val_split_annotations.json)

Files in the first three rows below come from the official code's `TRAIN`. MapDiff partitions them by city before creating examples. The annotation file comes from the official code's `VAL`. The code's split names identify the files precisely.

| MapDiff split | Cities | Sequence count | Supervision |
| --- | --- | ---: | --- |
| Training | Austin, Miami, Pittsburgh | 36 | Controlled geometry edits |
| Validation | Detroit | 8 | Controlled geometry edits |
| Held-out test | Washington, D.C. and Palo Alto | 16 | Controlled geometry edits |
| Held-out oracle vectors | Washington, D.C. | 13 | Real crosswalk events from different logs |

The loader assembles crossing polygons from paired edges, reads painted lane-boundary polylines, and filters invalid features and duplicate lines. The generator samples up to 120 valid features per log and creates four labels per feature. It applies small observation shifts and rotations for unchanged examples and larger geometric changes for modified examples. The added and removed classes have geometry on only one side. Coordinates remain in the dataset's native city-meter frame during training.

The 1,572-parameter classifier has two 32-neuron ReLU layers and four output classes. The default run uses seed 426, 24 epochs, batch size 256, cross-entropy, and AdamW at learning rate 0.002. The lowest validation loss picks the checkpoint. Automatic device selection uses MPS when available. Run `--device cpu` to reproduce the reported CPU experiment. The executed release used Python 3.14.3 and PyTorch 2.12.0 on CPU. The current service requirements specify a newer PyTorch minimum. Library and hardware differences can change exact weights.

## Fine-tuning and model selection

The second stage copies the best base checkpoint. It replays all 12,676 base cases and adds 6,338 translations of the same training features. Each feature moves in a seeded random direction by up to 0.62 m for the unchanged class and 0.80–2.70 m for the modified class. We optimize all layers for 64 epochs at 0.001 with a fresh AdamW optimizer. Epoch zero retains the original weights as a candidate. Selection uses the minimum loss on 5,760 Detroit examples including translations. Held-out cities are excluded from optimization and checkpoint selection.

To investigate adaptation, vary `--tune-epochs` or `--tune-learning-rate`, give each run its own `--output`, and compare validation curves. The rule threshold is chosen on the combined validation set. Use the run’s `config.baseline_threshold_m` to evaluate another experiment. The test cases are for final reporting.

## Review and serve

The notebook and CLI write `checkpoint.json`, `lab.json` and `metrics.json` to the ignored `artifacts/experiment` directory. The report includes the manifest hash, both weight identities, epoch histories, checkpoint and lab file digests, evaluation errors and CPU forward timing. Inference reloads the checkpoint and checks predictions against the in-memory model.

Set `SHERPAI_MAPDIFF_ARTIFACT_DIR` to an absolute experiment directory before starting the service to try it against registered surveys. For a bundled release, review all three files together under `release/`, update the executed notebook, attribution and evaluation, run the tests, and rebuild the web app. The sample lab remains tied to its build. To verify from the product directory with the environment active, run

```bash
SHERPAI_MAPDIFF_TEST_DATA_DIR="$PWD/data/tbv" PYTHONPATH="../../packages/mapping-contracts/python:." python -m pytest tests -q
```

## Inspect and replay an annotated crosswalk

Generate local GeoData requests from the pinned WDC subset. The converter uses the official city UTM origin and writes CRS84 coordinates. The added scenario has one annotated addition and 27 unchanged crossings. The removed scenario has two annotated removals and four unchanged crossings. [Official AV2 coordinate conversion](https://github.com/argoverse/av2-api/blob/main/src/av2/geometry/utm.py)

```bash
python -m mapdiff_ai.oracle_ingestion --scenario added --output artifacts/oracle-added
python -m mapdiff_ai.oracle_ingestion --scenario removed --output artifacts/oracle-removed
```

For either directory, submit `map-ingestion.json` and `observation-ingestion.json` to GeoData's `POST /api/geodata/v1/ingestions`, then use the returned map version and observation ID in MapDiff. The `expected.json` file lists reference changes. The generator adds the annotated crossing polygon or removes its overlapping map polygon from the reconstructed vectors. It retains the other crossings as context. Raw dataset inputs, generated requests and experimental checkpoints stay local.

An additional source inspection decoded one WDC front-center RGB frame at 1550 × 2048 pixels, its log's 8,851 timestamped ego poses, nine sensor extrinsics, seven camera intrinsics, and the local ground raster. It confirmed the calibration and pose fields required for a future raw-sensor vector extractor.
