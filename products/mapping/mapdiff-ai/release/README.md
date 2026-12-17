# MapDiff AI · geometry classifier

The [executed notebook](../MapDiff_AI.ipynb) trained and fine-tuned this 1,572-parameter network for noncommercial research on changes to aligned map vectors. See the [evaluation and limits](../../../../docs/MODEL_EVALUATION.md).

- `checkpoint.json` contains fine-tuned PyTorch weights, feature order and class order for the browser and Python service.
- `lab.json` contains the base network and synthetic geometry inputs encoded by the service vectorizer. Both models calculate their own scores.
- `metrics.json` contains SHA-256 checksums, experiment settings, epoch histories, evaluation and error examples. Replace all three files together when releasing a new experiment.

## Data credit and terms

This research release uses [Argoverse 2, Trust, but Verify](https://www.argoverse.org/av2.html) from the Argoverse team and [TbV event annotations](https://github.com/johnwlambert/tbv/tree/ff77e1cef9d383efb96f25a6dfaabf615c72d61b) from the dataset authors. See the [pinned sources](../data/tbv-subset-v1.json) and [dataset guide](https://argoverse.github.io/user-guide/datasets/map_change_detection.html).

SherpAI sampled and transformed vector geometries, generated controlled edits, constructed event replays, trained model weights and computed summary statistics. The research artifacts in this directory are shared under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). No raw maps, camera images or LiDAR scans are bundled. Use separately licensed training data and weights for commercial applications.
