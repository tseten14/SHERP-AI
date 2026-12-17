"""Only the installer accesses the network. Never accept model paths from clients."""

from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent / "weights"
ZOO = "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/"
MODELS = {
    "nanodet": (
        "object_detection_nanodet/object_detection_nanodet_2022nov.onnx",
        "4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186",
    ),
    "yunet": (
        "face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    ),
}


def verified(name, install=False):
    route, digest = MODELS[name]
    path = ROOT / Path(route).name
    if install and not path.exists():
        with urlopen(ZOO + route, timeout=60) as response:
            data = response.read(5_000_000)
        if sha256(data).hexdigest() != digest:
            raise ValueError(f"Invalid download for {name}")
        path.write_bytes(data)
    if not path.exists() or sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Missing or invalid {name} weights. Run python weights.py.")
    return str(path)


if __name__ == "__main__":
    ROOT.mkdir(exist_ok=True)
    for key in MODELS:
        print(verified(key, install=True))
