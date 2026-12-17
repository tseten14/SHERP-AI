"""Small supervised classifier for metric-space geometry correspondences."""

import json
from pathlib import Path

import numpy as np
import torch
from torch import nn

from .geometry import FEATURE_NAMES

CLASSES = ("unchanged", "added", "removed", "modified")
MODEL_ARCHITECTURE = "geometry-mlp-32x32-v1"


class GeometryChangeNet(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.network = nn.Sequential(
            nn.Linear(len(FEATURE_NAMES), 32),
            nn.ReLU(),
            nn.Linear(32, 32),
            nn.ReLU(),
            nn.Linear(32, len(CLASSES)),
        )

    def forward(self, features: torch.Tensor) -> torch.Tensor:
        return self.network(features)


def choose_device(option: str) -> torch.device:
    if option == "auto":
        option = "mps" if torch.backends.mps.is_available() else "cpu"
    if option == "mps" and not torch.backends.mps.is_available():
        raise ValueError("MPS is unavailable. Select CPU or automatic device selection.")
    return torch.device(option)


def load_checkpoint(path: Path) -> tuple[GeometryChangeNet, str]:
    # A portable JSON checkpoint lets the web lab and the service share weights.
    portable = path.suffix == ".json"
    payload = json.loads(path.read_bytes()) if portable else torch.load(path, map_location="cpu", weights_only=True)
    if (
        payload.get("architecture") != MODEL_ARCHITECTURE
        or tuple(payload.get("feature_names", ())) != FEATURE_NAMES
        or tuple(payload.get("classes", ())) != CLASSES
        or not isinstance(payload.get("version"), str)
        or not payload["version"]
    ):
        raise ValueError("Checkpoint architecture or features do not match this runtime")
    model = GeometryChangeNet()
    weights = payload["state_dict"]
    if portable:
        weights = {key: torch.tensor(value, dtype=torch.float32) for key, value in weights.items()}
    model.load_state_dict(weights, strict=True)
    if not all(torch.isfinite(tensor).all() for tensor in model.state_dict().values()):
        raise ValueError("Checkpoint has non-finite weights")
    return model.eval(), payload["version"]


@torch.inference_mode()
def probabilities(model: GeometryChangeNet, vectors: np.ndarray) -> np.ndarray:
    batch = torch.from_numpy(vectors).to(next(model.parameters()).device)
    return model(batch).softmax(dim=1).cpu().numpy()
