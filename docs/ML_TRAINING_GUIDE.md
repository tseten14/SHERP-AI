# MapDiff training guide

The first model learns geometric change classification from Argoverse 2 Trust, but Verify (TbV) map vectors and controlled perturbations. Its inputs represent an existing map and the output of an upstream, georeferenced vector extractor. An independent annotation-based test covers real crosswalk additions and deletions conditional on a reconstructed vector observation.

## Dataset selection

| Dataset | Available evidence | Fit for MapDiff |
| --- | --- | --- |
| **Argoverse 2 TbV** | Per-log vector HD maps, calibrated ring cameras, LiDAR, ego poses, and released change polygons or endpoints for annotated events | Selected for vector training and a geographically held-out crosswalk test. The official guide lists 1,043 logs and 922 GB extracted |
| **Argoverse 2 Sensor** | HD maps and pose-aligned sensors from six cities, with 3D object annotations | Suitable for future vector extraction. TbV provides the dedicated change labels used here |
| **MUNO21** | Pre-change road graphs, later NAIP imagery, and post-change road graphs | Suitable for road-network updates at aerial-image scale. Its graphs and annotations do not cover the lane-boundary and crosswalk tasks in this model |

TbV data use CC BY-NC-SA 4.0. Argoverse distributes its dataset API under MIT. The official AWS bucket permits anonymous object downloads. The MUNO21 authors provide a public archive and identify NAIP and OpenStreetMap as inputs. Consult the dataset owners before incorporating additional assets into a release. [TbV user guide](https://argoverse.github.io/user-guide/datasets/map_change_detection.html) · [Argoverse 2 and data terms](https://www.argoverse.org/av2.html) · [AWS Open Data Registry](https://registry.opendata.aws/argoverse/) · [MUNO21](https://favyen.com/muno21/)

## Download and train

From the repository root, use a Python environment with PyTorch support and system `curl`.

```bash
cd products/mapdiff-ai
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt pytest

python -m mapdiff_ai.dataset
python -m mapdiff_ai.train --device auto
python -m mapdiff_ai.evaluate artifacts/checkpoint.pt --baseline-threshold 1.0
```

The manifest in `products/mapdiff-ai/data/tbv-subset-v1.json` pins 73 individual vector objects by key and SHA-256. The 16.0 MB map subset and 372 KB annotation file download into the ignored `data/tbv` directory. The annotation revision is `ff77e1cef9d383efb96f25a6dfaabf615c72d61b` in the dataset authors' repository. The CLI checks object integrity on import. [Official split source](https://github.com/johnwlambert/tbv/blob/ff77e1cef9d383efb96f25a6dfaabf615c72d61b/tbv/splits.py) · [Official annotation file](https://github.com/johnwlambert/tbv/blob/ff77e1cef9d383efb96f25a6dfaabf615c72d61b/labeled_data/tbv_val_split_annotations.json)

Files in the first three rows below come from the official code's `TRAIN`. MapDiff partitions them by city before creating examples. The annotation file comes from the official code's `VAL`. The code's split names identify the files precisely.

| MapDiff split | Cities | Sequence count | Supervision |
| --- | --- | ---: | --- |
| Training | Austin, Miami, Pittsburgh | 36 | Controlled geometry edits |
| Validation | Detroit | 8 | Controlled geometry edits |
| Held-out test | Washington, D.C. and Palo Alto | 16 | Controlled geometry edits |
| Held-out oracle vectors | Washington, D.C. | 13 | Real crosswalk events from different logs |

The loader assembles crossing polygons from paired edges, reads painted lane-boundary polylines, and filters invalid features and duplicate lines. The generator samples up to 120 valid features per log and creates four labels per feature. It applies small observation shifts and rotations for unchanged examples and larger geometric changes for modified examples. The added and removed classes have geometry on only one side. Coordinates remain in the dataset's native city-meter frame during training.

The 1,572-parameter classifier has two 32-neuron ReLU layers and four output classes. The default run uses seed 426, 24 epochs, batch size 256, cross-entropy, and AdamW at learning rate 0.002. The lowest validation loss picks the checkpoint. Automatic device selection uses MPS when available. Run `--device cpu` to reproduce the reported CPU experiment. Each training run writes a weight-only checkpoint, its hash, input manifest identity, and metrics to the ignored `artifacts` directory.

## Inspect and replay an annotated crosswalk

Generate local GeoData requests from the pinned WDC subset. The converter uses the official city UTM origin and writes CRS84 coordinates. The added scenario has one annotated addition and 27 unchanged crossings. The removed scenario has two annotated removals and four unchanged crossings. [Official AV2 coordinate conversion](https://github.com/argoverse/av2-api/blob/main/src/av2/geometry/utm.py)

```bash
python -m mapdiff_ai.oracle_ingestion --scenario added --output artifacts/oracle-added
python -m mapdiff_ai.oracle_ingestion --scenario removed --output artifacts/oracle-removed
```

For either directory, submit `map-ingestion.json` and `observation-ingestion.json` to GeoData's `POST /api/geodata/v1/ingestions`, then use the returned map version and observation ID in MapDiff. The `expected.json` file lists reference changes. The generator adds the annotated crossing polygon or removes its overlapping map polygon from the reconstructed vectors. It retains the other crossings as context. Dataset inputs, generated request payloads, and checkpoints stay local.

An additional source inspection decoded one WDC front-center RGB frame at 1550 × 2048 pixels, its log's 8,851 timestamped ego poses, nine sensor extrinsics, seven camera intrinsics, and the local ground raster. It confirmed the calibration and pose fields required for a future raw-sensor vector extractor.
