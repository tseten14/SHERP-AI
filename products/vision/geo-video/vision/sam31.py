"""SAM 3.1 video tracker for Geo-Video.

Uses Meta's multiplex checkpoint (facebook/sam3.1, sam3.1_multiplex.pt)
through the official SAM 3 package. Text prompts are tracked from the
first frame, then drawn as silhouettes.
"""

from __future__ import annotations

import os
import sys
import types
from pathlib import Path

import cv2
import numpy as np

from models import Detection
from vision.sam3 import _plausible_road_box

PROMPTS = ("car", "truck", "bus", "person")
# A few SAM kernels have no Metal implementation. PyTorch runs those on CPU.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")


def _local_device() -> str:
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _cpu_distance_transform(data):
    """Same result as the CUDA Triton kernel: distance to the nearest zero."""
    import torch

    planes = data.detach().to("cpu").numpy()
    distances = [
        cv2.distanceTransform((plane != 0).astype(np.uint8), cv2.DIST_L2, 0)
        for plane in planes
    ]
    stacked = np.stack(distances).astype(np.float32) if distances else np.zeros_like(planes, dtype=np.float32)
    return torch.from_numpy(stacked).to(device=data.device)


def _allow_sam31_import() -> None:
    """The official package still calls pkg_resources, which setuptools 84 removed."""
    if "pkg_resources" in sys.modules:
        return
    module = types.ModuleType("pkg_resources")

    def resource_filename(package: str, resource: str) -> str:
        from importlib.resources import files

        return str(files(package).joinpath(resource))

    module.resource_filename = resource_filename
    sys.modules["pkg_resources"] = module
    # The official distance transform is a CUDA Triton kernel. Mac inference uses OpenCV.
    if "sam3.model.edt" not in sys.modules:
        edt = types.ModuleType("sam3.model.edt")
        edt.edt_triton = _cpu_distance_transform
        sys.modules["sam3.model.edt"] = edt


def _retarget_cuda_calls(device: str) -> None:
    """The 3.1 builder and tracker hard-code CUDA. Send that work to this Mac."""
    import torch

    if device == "cuda":
        return

    def cuda(self, *_args, **_kwargs):
        return self.to(device)

    torch.nn.Module.cuda = cuda

    def _cuda_spec(value) -> bool:
        if isinstance(value, str):
            return value == "cuda" or value.startswith("cuda:")
        return getattr(value, "type", None) == "cuda"

    def _map_device_kw(kwargs):
        if _cuda_spec(kwargs.get("device")):
            kwargs = dict(kwargs)
            kwargs["device"] = device
        return kwargs

    if not getattr(torch.zeros, "_sherp_cuda_remap", False):
        for name in ("zeros", "ones", "empty", "full", "tensor", "as_tensor", "arange", "randn", "rand"):
            original = getattr(torch, name)

            def wrapped(*args, _original=original, **kwargs):
                return _original(*args, **_map_device_kw(kwargs))

            wrapped._sherp_cuda_remap = True
            setattr(torch, name, wrapped)

    if not getattr(torch.Tensor.to, "_sherp_cuda_remap", False):
        original_to = torch.Tensor.to

        def tensor_to(self, *args, **kwargs):
            if args and _cuda_spec(args[0]):
                args = (device, *args[1:])
            return original_to(self, *args, **_map_device_kw(kwargs))

        tensor_to._sherp_cuda_remap = True
        torch.Tensor.to = tensor_to

    if not getattr(torch.Tensor.numpy, "_sherp_cuda_remap", False):
        original_numpy = torch.Tensor.numpy

        def tensor_numpy(self, *args, **kwargs):
            if self.device.type != "cpu":
                self = self.detach().to("cpu")
            return original_numpy(self, *args, **kwargs)

        tensor_numpy._sherp_cuda_remap = True
        torch.Tensor.numpy = tensor_numpy

    def tensor_cuda(self, *_args, **_kwargs):
        return self.to(device)

    torch.Tensor.cuda = tensor_cuda
    torch.Tensor.pin_memory = lambda self, *_args, **_kwargs: self

    class _MacDeviceProperties:
        major = 0
        minor = 0
        name = "mps" if device == "mps" else "cpu"

    torch.cuda.get_device_properties = lambda _index=0: _MacDeviceProperties()
    torch.cuda.current_device = lambda: 0

    def _no_cuda_memory(*_args, **_kwargs):
        raise RuntimeError("CUDA is not available")

    torch.cuda.mem_get_info = _no_cuda_memory

    if not getattr(torch.autocast, "_sherp_cuda_remap", False):
        original_autocast = torch.autocast

        def autocast(*args, **kwargs):
            requested = kwargs.get("device_type", args[0] if args else None)
            if requested == "cuda":
                if args:
                    args = (device, *args[1:])
                else:
                    kwargs = dict(kwargs)
                    kwargs["device_type"] = device
            return original_autocast(*args, **kwargs)

        autocast._sherp_cuda_remap = True
        torch.autocast = autocast

    # Load the tracker while torch.device is still a class. `str | torch.device`
    # crashes if that name has already been replaced with a function.
    import sam3.model.sam3_multiplex_base  # noqa: F401
    import sam3.model.sam3_multiplex_detector  # noqa: F401
    import sam3.model.sam3_multiplex_tracking  # noqa: F401
    import sam3.model.sam3_multiplex_video_predictor  # noqa: F401
    import sam3.model.video_tracking_multiplex  # noqa: F401
    import sam3.model.video_tracking_multiplex_demo  # noqa: F401
    import sam3.model_builder  # noqa: F401

    real_device = torch.device
    if not isinstance(real_device, type):
        return

    def device_factory(*args, **kwargs):
        spec = args[0] if args else kwargs.get("type")
        if isinstance(spec, str) and (spec == "cuda" or spec.startswith("cuda:")):
            return real_device(device)
        if isinstance(spec, real_device) and spec.type == "cuda":
            return real_device(device)
        return real_device(*args, **kwargs)

    torch.device = device_factory
    _replace_fused_mlp()


def _move_rope_tables(module, device: str) -> None:
    """RoPE tables are plain attributes, so .to(mps) leaves the real/imag copies on CPU."""
    import torch

    for part in module.modules():
        for name in ("freqs_cis", "freqs_cis_real", "freqs_cis_imag"):
            value = getattr(part, name, None)
            if torch.is_tensor(value) and value.device.type != device:
                setattr(part, name, value.to(device))


def _replace_fused_mlp() -> None:
    """The bundled MLP kernel is CUDA-only. Metal runs a normal linear + GELU."""
    import torch
    import torch.nn.functional as F

    import sam3.model.vitdet as vitdet
    import sam3.perflib.fused as fused

    def addmm_act(activation, linear, mat1):
        hidden = F.linear(mat1, linear.weight, linear.bias)
        if activation in (F.relu, torch.nn.ReLU):
            return F.relu(hidden)
        if activation in (F.gelu, torch.nn.GELU):
            return F.gelu(hidden, approximate="tanh")
        raise ValueError(f"Unexpected activation {activation}")

    fused.addmm_act = addmm_act
    vitdet.addmm_act = addmm_act


def ready() -> bool:
    try:
        _allow_sam31_import()
        import sam3.model_builder  # noqa: F401
    except Exception:
        return False
    if os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN"):
        return True
    cache = Path.home() / ".cache" / "huggingface" / "hub" / "models--facebook--sam3.1"
    return cache.is_dir()


def _outline(mask: np.ndarray) -> list[tuple[int, int]]:
    if mask.ndim == 3:
        mask = np.squeeze(mask)
    if mask.ndim != 2 or int((mask > 0).sum()) < 8:
        return []
    binary = (mask > 0).astype(np.uint8)
    contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return []
    contour = max(contours, key=cv2.contourArea)
    if cv2.contourArea(contour) < 16:
        return []
    peri = cv2.arcLength(contour, True)
    approx = cv2.approxPolyDP(contour, max(1.0, 0.0035 * peri), True)
    points = [(max(0, int(p[0][0])), max(0, int(p[0][1]))) for p in approx]
    if len(points) > 72:
        points = points[:: max(1, len(points) // 72)]
    return points if len(points) >= 3 else []


def _numpy(value):
    if value is None:
        return None
    if hasattr(value, "detach"):
        value = value.detach().cpu().numpy()
    return np.asarray(value)


class Sam31Dashcam:
    """Track road users once, then serve one frame at a time to the worker."""

    version = "Meta SAM 3.1 multiplex video tracker"
    capabilities = ("person", "bicycle", "car", "motorcycle", "bus", "truck", "traffic light", "stop sign")

    def __init__(self, threshold: float = 0.35):
        self.threshold = threshold
        self.preprocess_s = 0.0
        self.graph_s = 0.0
        self._frames: dict[int, list[Detection]] = {}
        self._cursor = 0

    def track(self, video: Path, notify=None) -> None:
        import gc

        import torch

        device = _local_device()
        _allow_sam31_import()
        _retarget_cuda_calls(device)
        from sam3.model_builder import build_sam3_predictor

        if notify:
            notify(stage="Loading SAM 3.1")
        predictor = build_sam3_predictor(
            version="sam3.1",
            use_fa3=False,
            compile=False,
            warm_up=False,
            async_loading_frames=False,
            max_num_objects=24,
            multiplex_count=16,
            use_rope_real=True,
        )
        original_init = predictor.model.init_state

        def init_state(*args, **kwargs):
            kwargs.pop("offload_state_to_cpu", None)
            return original_init(*args, **kwargs)

        predictor.model.init_state = init_state
        _move_rope_tables(predictor.model, device)
        try:
            started = predictor.handle_request(
                {"type": "start_session", "resource_path": str(video), "offload_video_to_cpu": True}
            )
            session_id = started["session_id"]
            custom = (os.environ.get("SAM31_PROMPTS") or "").strip()
            prompts = tuple(part.strip() for part in custom.split(",") if part.strip()) or PROMPTS
            for prompt in prompts:
                if notify:
                    notify(stage=f"SAM 3.1 tracking {prompt}")
                predictor.handle_request(
                    {
                        "type": "add_prompt",
                        "session_id": session_id,
                        "frame_index": 0,
                        "text": prompt,
                        "output_prob_thresh": self.threshold,
                    }
                )
                for packet in predictor.handle_stream_request(
                    {
                        "type": "propagate_in_video",
                        "session_id": session_id,
                        "propagation_direction": "forward",
                        "output_prob_thresh": self.threshold,
                    }
                ):
                    self._store(packet["frame_index"], prompt, packet["outputs"])
            predictor.handle_request({"type": "close_session", "session_id": session_id})
        finally:
            del predictor
            gc.collect()
            if device == "mps":
                torch.mps.empty_cache()

    def _store(self, frame: int, label: str, outputs: dict) -> None:
        ids = _numpy(outputs.get("out_obj_ids"))
        probs = _numpy(outputs.get("out_probs"))
        boxes = _numpy(outputs.get("out_boxes_xywh"))
        masks = _numpy(outputs.get("out_binary_masks"))
        if ids is None or len(ids) == 0:
            return
        height = int(masks.shape[-2]) if masks is not None and masks.ndim >= 2 else 0
        width = int(masks.shape[-1]) if masks is not None and masks.ndim >= 2 else 0
        found = self._frames.setdefault(int(frame), [])
        for index, score in enumerate(probs if probs is not None else []):
            confidence = float(score)
            if confidence < self.threshold:
                continue
            mask = masks[index] if masks is not None else None
            outline = _outline(mask) if mask is not None else []
            if outline:
                xs = [p[0] for p in outline]
                ys = [p[1] for p in outline]
                box = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
            elif boxes is not None and width and height:
                x, y, w, h = (float(v) for v in boxes[index])
                box = (
                    int(x * width),
                    int(y * height),
                    int((x + w) * width),
                    int((y + h) * height),
                )
            else:
                continue
            if box[0] >= box[2] or box[1] >= box[3]:
                continue
            if width and height and not _plausible_road_box(label, box, width, height, confidence):
                continue
            found.append(
                Detection(
                    label=label,
                    confidence=min(1.0, confidence),
                    box=box,
                    outline=outline[:72],
                )
            )

    def infer(self, _image: np.ndarray) -> list[Detection]:
        frame = self._frames.get(self._cursor, [])
        self._cursor += 1
        return frame

    def close(self) -> None:
        self._frames.clear()
