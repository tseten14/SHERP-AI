# GeoVision v2 road model

The GeoVision option runs three local ONNX graphs. The object detector is a fine-tuned Ultralytics YOLO11n. The lane and road network reuses the original SherpAI GeoVision pyramid and decoder and learns new outputs from human-labeled dashcam masks. The v1 context graph still supplies experimental weather, relative closeness and auxiliary semantic classes. The separate open-source option runs NanoDet and OpenCV.

## Training data and selection

- Object fine-tuning used 455 class-balanced COCO images plus 74 road-facing comma10k frames. Human COCO boxes supervise the image detector. The extra road frames include 56 moving-object boxes with class estimates from the pretrained detector and extents from overlapping human-labeled movable masks. The sampler rejects large unaccounted movable regions and caps background examples at 38. Small actors and teacher errors can remain. The 80-class head preserves the pretrained vocabulary. The player exposes the eight classes evaluated below. [COCO and image terms](https://cocodataset.org/#termsofuse) · [comma10k and its MIT license](https://github.com/commaai/comma10k)
- The detector starts from Ultralytics' official COCO-trained YOLO11n. Five epochs at 640 pixels fine-tune the neck and detection head with AdamW. The backbone stays frozen. Validation used 76 distinct images. The checkpoint was selected on validation fitness. The COCO subset comes from val2017 and has its own train, validation and test image IDs, so the resulting scores are specific to this subset. YOLO11n and its fine-tuned weights use Ultralytics' licensing terms. [YOLO11](https://docs.ultralytics.com/models/yolo11/) · [Ultralytics license](https://www.ultralytics.com/license)
- Road and lane training used 600 comma10k color images at 384 × 224, with 84 validation and 96 test images. Camera IDs stay in one split across both tasks. The target preserves the fractional area of thin paint and includes paint in the road mask. Training uses exposure, scale, translation and horizontal flip augmentation. The best validation checkpoint across 18 epochs maximizes lane IoU plus one quarter of road IoU.
- The Kranj recording and all bundled player samples were excluded from both fits. The lane decoder follows observed paint, estimates at most one boundary per side and blends adjacent probability maps over short time intervals. Curves, glare and very distant paint can still produce missing or partial lines. The other lane and scene measurements from the original study are historical. [Kranj labels and scoped evaluation](vision/kranj.py)

## Held-out results

| Measure | Original v1 | Road v2 |
| --- | ---: | ---: |
| Kranj tracked car observations matched at IoU ≥ 0.5 | 1 / 29 | 25 / 29 |
| Correct / reported Kranj car observations | 1 / 16 | 25 / 31 |
| Kranj raw car AP50 | 2.0% | 78.6% |
| Lane paint mask IoU on 96 held-out comma10k frames | 9.0% | 52.4% |
| Road surface mask IoU on the same frames | 13.2% | 82.1% |
| Test frames with a drawn boundary | 30 / 96 | 62 / 96 |
| Drawn boundary pixels within two mask cells of labeled paint | 80.8% | 96.7% |

Kranj covers 15 annotated frames in two windows of one drive. Matching is limited to passenger cars in the labeled part of the frame. Counts include repeated observations of the same vehicle. Lane and road IoU pool pixels across the test images. They measure mask overlap. The line-pixel measure rasterizes the actual player polylines on the 192 × 112 label grid and counts proximity to human-labeled paint. Lane identity over time requires separate sequence labels.

On the 94-image object test, matched / labeled instances at confidence 0.35 and IoU ≥ 0.5 were 56/122 cars, 170/349 people, 23/32 buses, 6/28 trucks, 16/28 motorcycles, 12/45 bicycles, 18/65 traffic lights and 5/10 stop signs. Crowd annotations are excluded. Predictions on crowds can count as false positives. [Per-class results and prediction counts](reports/real-road-v2.json)

The unmodified YOLO11n starting checkpoint also matched 25/29 tracked Kranj cars. Its Kranj AP50 was 83.3%, compared with 78.6% after fine-tuning. On the 94-image object test, fine-tuning raised correct matches from 295 to 306 of 679 at the player threshold, while false positives increased from 63 to 115. Most of the Kranj improvement over v1 comes from the pretrained detector. The new lane results come from adapting the original GeoVision network.

## Reproduce locally

Run from the Geo-Video directory. Use a separate Python 3.11 training environment with the modules in requirements-ml.txt plus ultralytics 8.4.239 and torchvision 0.29.2. Runtime inference only requires the service requirements. The original v1 specialist PyTorch checkpoint initializes the lane encoder and decoder. The original setup is in [the v1 model card](PHASE2.md).

```sh
python -m vision.real_data objects lab/road-training
python -m vision.real_data lanes lab/road-training
curl -fLsS https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt -o lab/road-training/yolo11n.pt
python -m vision.road_boxes lab/road-training --device mps
python -m vision.real_objects lab/road-training lab/road-runs --device mps
python -m vision.real_lanes lab/road-training lab/specialists/best.safetensors lab/road-runs/lanes --device mps
python -m vision.real_score lab/road-training lab/road-runs/evaluation.json
```

Use CPU in place of MPS on machines without Apple GPU support. Pass --reference-detector with an upstream YOLO11n ONNX export to reproduce the object-only comparison. The scorer reads the deployed graphs in vision/checkpoints/road_v2 and the original lab release. The runtime validates the SHA-256 of every graph before use. The ONNX detector and PyTorch checkpoint were compared on 12 validation images. The largest differences were 0.011 input pixels and 0.000030 in class probability. Training images and intermediate runs stay in local lab storage.
