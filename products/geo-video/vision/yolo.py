"""Pretrained Ultralytics YOLO11n, exported from the COCO seed in real_objects.py.

The ONNX export uses 640 × 640 RGB input, opset 17 and no embedded NMS.
See checkpoints/road_v2/YOLO-LICENSE.txt for the shared Ultralytics license.
"""

from hashlib import sha256
from pathlib import Path
from time import perf_counter

import onnxruntime as ort

from .data import CLASSES
from .road_provider import letterbox, objects

CHECKPOINT = (
    Path(__file__).resolve().parent / "checkpoints" / "yolo11n" / "yolo11n.onnx"
)
SHA256 = "85919174b8a23e8a22015cd73f7a0aa84f1eedec924ac78e8833689853ac5505"


def _verified_graph():
    graph = CHECKPOINT.read_bytes()
    if sha256(graph).hexdigest() != SHA256:
        raise ValueError("Invalid YOLO11n checkpoint checksum")
    return graph


def ready():
    try:
        _verified_graph()
    except (OSError, ValueError):
        return False
    return True


class YOLO11n:
    version = "Ultralytics YOLO11n COCO " + SHA256[:12]
    capabilities = CLASSES

    def __init__(self, threshold=0.17):
        cfg = ort.SessionOptions()
        cfg.intra_op_num_threads = 2
        self.net = ort.InferenceSession(
            _verified_graph(), cfg, providers=["CPUExecutionProvider"]
        )
        self.threshold = threshold
        self.preprocess_s = self.graph_s = 0.0

    def infer(self, image):
        started = perf_counter()
        blob, transform = letterbox(image)
        prepared = perf_counter()
        self.preprocess_s += prepared - started
        output = self.net.run(None, {"images": blob})[0]
        self.graph_s += perf_counter() - prepared
        return objects(output, transform, image.shape[:2], self.threshold)

    def close(self):
        self.net = None
