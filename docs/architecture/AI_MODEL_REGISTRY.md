# AI model registry

Status is what the repository and local runs show. A weight file on disk is not an integration.

| Model | Purpose | Where | Status |
| --- | --- | --- | --- |
| `mapdiff-geometry-v2-f0c645770ea6` | Score aligned crosswalk polygons and lane boundaries for review | [Training notebook](../../products/mapping/mapdiff-ai/MapDiff_AI.ipynb) and [release](../../products/mapping/mapdiff-ai/release/README.md) | Integrated in MapDiff AI. Controlled geometry and reconstructed event results are in the [evaluation report](../MODEL_EVALUATION.md). |
| `facebook/sam3` | Image segmentation for footprints, entrances and dashcam frames | `products/vision/cv-scan-satellite/backend/sam3_service.py`, `products/vision/a2-footprints/backend/model_service/sam3_service.py` | Integrated. Transformers checkpoint. |
| `facebook/sam3.1` | Multiplex tracker. Video in Geo-Video. One still image in CV Scan and footprints | `products/vision/geo-video/vision/sam31.py`, `products/vision/cv-scan-satellite/backend/sam31_service.py` | Integrated. Official `sam3` package, checkpoint `sam3.1_multiplex.pt`. On a Mac without CUDA, inference is retargeted to Metal or CPU. |
| `depth-anything/DA3-BASE` | Relative depth, points, optional mesh | `data-pipeline/depth-anything3.py`, `.venv-da3` | Offline only. Diagnostic images can be shown. The mesh is not drawn on the road. |
| `depth-anything/DA3METRIC-LARGE` | Optional metric depth | Same script, `--metric` | Code path exists. Not the default. Not used for the Main Street sheet. |
| `stabilityai/TripoSR` via `abstract3d` 0.3.2 | One object to a textured GLB | `data-pipeline/triposr-asset.py`, `.venv-triposr` | Local chair test passed. No urban asset is in the simulation. |
| `microsoft/Florence-2-base-ft` | Caption, boxes, OCR | `data-pipeline/florence2.py`, `.venv-florence2` | One cached Main Street JSON. Notes panel only. |
| `facebook/dinov3-vitl16-pretrain-sat493m` | Satellite embeddings | None | Access denied for the existing Hugging Face login. Do not vendor weights. |

Token handling: the Hugging Face token stays in the user cache or an uncommitted env file. Do not print it, commit it, or copy it into `apps/web`.

## What each model may change

```mermaid
flowchart LR
  Photo[Street photo] --> Florence[Florence-2 text and boxes]
  Photo --> SAM[SAM 3 masks]
  Photo --> DA3[DA3 relative depth]
  Object[Isolated object photo] --> Tripo[TripoSR GLB]
  Aerial[Aerial tile] --> DINO[DINOv3 later]
  Florence --> Notes[Diagnostic notes]
  SAM --> Editor[A2 review]
  DA3 --> Diagnostic[Diagnostic images]
  Tripo --> Hold[Hold until a photo set exists]
  DINO --> Hold
  Notes --> SimUI[Optional RealWorld panel]
  Editor -.->|not wired| Sim[Simulation physics]
  Diagnostic -.->|mesh withheld| Sim
```

Florence, SAM, and DA3 were run on the same Wikimedia Main Street photo. Their outputs are not fused into one geographic object. Boxes are pixels. Depth is relative. Masks mark cars and people so they can be kept out of a static mesh. None of that output is a surveyed coordinate.

## Environments

| Path | Python | Used for |
| --- | --- | --- |
| `data-pipeline/.venv-da3` | 3.11, torch 2.11, MPS | DA3. Transformers is not installed here. |
| `products/vision/a2-footprints/.venv-model` | torch 2.10, transformers 5.3 | SAM 3. |
| `data-pipeline/.venv-triposr` | system torch, transformers 5.24 | TripoSR. |
| `data-pipeline/.venv-florence2` | system torch, transformers 4.46.3 | Florence-2. Transformers 5 cannot load this checkpoint. |

Do not merge these environments. Do not load more than one of these models in the same process. All four are gitignored.
