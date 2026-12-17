"""SAM 3.1 still-image detection for CV Scan and Building Footprints.

Uses Meta's multiplex checkpoint (facebook/sam3.1) through the official SAM 3
package. A satellite tile or street photo is one frame: text prompts are added
on that frame and the tracker returns instance masks.
"""

from __future__ import annotations

import os

# Read before torch is imported. A few SAM kernels have no Metal implementation.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import gc
import logging
import sys
import tempfile
import time
import types
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from sam3_service import SATELLITE_PROMPTS, STREETVIEW_PROMPTS, _cap_per_class, _nms

logger = logging.getLogger(__name__)

_PREDICTOR = None
# 1008 is the network size, but that input crashes the multiplex tracker on Metal.
_MAX_SIDE = 768


def _device() -> str:
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _cpu_distance_transform(data):
    import torch

    planes = data.detach().to("cpu").numpy()
    distances = [
        cv2.distanceTransform((plane != 0).astype(np.uint8), cv2.DIST_L2, 0)
        for plane in planes
    ]
    stacked = np.stack(distances).astype(np.float32) if distances else np.zeros_like(planes, dtype=np.float32)
    return torch.from_numpy(stacked).to(device=data.device)


def _allow_import() -> None:
    if "pkg_resources" not in sys.modules:
        module = types.ModuleType("pkg_resources")

        def resource_filename(package: str, resource: str) -> str:
            from importlib.resources import files

            return str(files(package).joinpath(resource))

        module.resource_filename = resource_filename
        sys.modules["pkg_resources"] = module
    if "sam3.model.edt" not in sys.modules:
        edt = types.ModuleType("sam3.model.edt")
        edt.edt_triton = _cpu_distance_transform
        sys.modules["sam3.model.edt"] = edt


def _retarget_cuda(device: str) -> None:
    import torch

    if device == "cuda":
        return

    def cuda(self, *_args, **_kwargs):
        return self.to(device)

    torch.nn.Module.cuda = cuda

    def cuda_spec(value) -> bool:
        if isinstance(value, str):
            return value == "cuda" or value.startswith("cuda:")
        return getattr(value, "type", None) == "cuda"

    def map_device(kwargs):
        if cuda_spec(kwargs.get("device")):
            kwargs = dict(kwargs)
            kwargs["device"] = device
        return kwargs

    if not getattr(torch.zeros, "_sherp_cuda_remap", False):
        for name in ("zeros", "ones", "empty", "full", "tensor", "as_tensor", "arange", "randn", "rand"):
            original = getattr(torch, name)

            def wrapped(*args, _original=original, **kwargs):
                return _original(*args, **map_device(kwargs))

            wrapped._sherp_cuda_remap = True
            setattr(torch, name, wrapped)

    if not getattr(torch.Tensor.to, "_sherp_cuda_remap", False):
        original_to = torch.Tensor.to

        def tensor_to(self, *args, **kwargs):
            if args and cuda_spec(args[0]):
                args = (device, *args[1:])
            return original_to(self, *args, **map_device(kwargs))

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

    torch.Tensor.cuda = lambda self, *_args, **_kwargs: self.to(device)
    torch.Tensor.pin_memory = lambda self, *_args, **_kwargs: self

    class _Props:
        major = 0
        minor = 0
        name = device

    torch.cuda.get_device_properties = lambda _index=0: _Props()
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

    import sam3.model.sam3_multiplex_base  # noqa: F401
    import sam3.model.sam3_multiplex_detector  # noqa: F401
    import sam3.model.sam3_multiplex_tracking  # noqa: F401
    import sam3.model.sam3_multiplex_video_predictor  # noqa: F401
    import sam3.model.video_tracking_multiplex  # noqa: F401
    import sam3.model.video_tracking_multiplex_demo  # noqa: F401
    import sam3.model_builder  # noqa: F401

    # Keep torch.device a real type. Replacing it breaks isinstance(..., torch.device).
    _replace_fused_mlp()


def _replace_fused_mlp() -> None:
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


def _move_rope_tables(module, device: str) -> None:
    import torch

    for part in module.modules():
        for name in ("freqs_cis", "freqs_cis_real", "freqs_cis_imag"):
            value = getattr(part, name, None)
            if torch.is_tensor(value) and value.device.type != device:
                setattr(part, name, value.to(device))


def ready() -> bool:
    try:
        _allow_import()
        import sam3.model_builder  # noqa: F401
    except Exception:
        return False
    if os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN"):
        return True
    cache = Path.home() / ".cache" / "huggingface" / "hub" / "models--facebook--sam3.1"
    return cache.is_dir()


def _predictor():
    global _PREDICTOR
    if _PREDICTOR is not None:
        return _PREDICTOR
    device = _device()
    _allow_import()
    try:
        _retarget_cuda(device)
        from sam3.model_builder import build_sam3_predictor
    except Exception as exc:
        raise RuntimeError(
            "SAM 3.1 needs the SAM 3 package and HF_TOKEN for facebook/sam3.1."
        ) from exc
    logger.info("Loading SAM 3.1 multiplex checkpoint")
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
    _PREDICTOR = predictor
    return predictor


def _numpy(value):
    if value is None:
        return None
    if hasattr(value, "detach"):
        value = value.detach().float().cpu().numpy()
    return np.asarray(value)


def _outline(mask: np.ndarray, scale_x: float, scale_y: float) -> list[list[float]]:
    if mask.ndim == 3:
        mask = np.squeeze(mask)
    if mask.ndim != 2 or int((mask > 0).sum()) < 12:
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
    points = [[float(p[0][0]) * scale_x, float(p[0][1]) * scale_y] for p in approx]
    if len(points) > 72:
        step = max(1, len(points) // 72)
        points = points[::step]
    return points if len(points) >= 3 else []


def _prompts(mode: str) -> tuple[str, ...]:
    custom = (os.environ.get("SAM31_PROMPTS") or "").strip()
    if custom:
        return tuple(part.strip() for part in custom.split(",") if part.strip())
    if mode == "satellite":
        # One prompt. The extra roof and warehouse prompts crash the next still image on Metal.
        return ("building",)
    return tuple(STREETVIEW_PROMPTS)


def _label(mode: str, prompt: str) -> str:
    if mode == "satellite":
        return "building"
    if prompt in STREETVIEW_PROMPTS or prompt in {"door", "entrance", "front door", "building entrance"}:
        return "entrance"
    return prompt


def _drop_predictor() -> None:
    """A second still image reuses stale Metal ids and crashes. Drop the tracker and build a new one."""
    global _PREDICTOR
    predictor = _PREDICTOR
    _PREDICTOR = None
    if predictor is not None:
        del predictor
    gc.collect()
    try:
        import torch

        if torch.backends.mps.is_available():
            torch.mps.empty_cache()
    except Exception:
        pass


def run_sam31_detection(image_bytes: bytes, mode: str = "streetview") -> dict:
    """Detect on one still. Returns the same JSON shape as SAM 3."""
    if not ready():
        raise RuntimeError("SAM 3.1 needs the SAM 3 package and HF_TOKEN for facebook/sam3.1.")
    try:
        return _run_sam31_detection(image_bytes, mode)
    except Exception:
        logger.exception("SAM 3.1 %s failed on the cached tracker; retrying once", mode)
        _drop_predictor()
        return _run_sam31_detection(image_bytes, mode)


def _run_sam31_detection(image_bytes: bytes, mode: str = "streetview") -> dict:
    start = time.perf_counter()
    image = Image.open(__import__("io").BytesIO(image_bytes)).convert("RGB")
    width, height = image.size
    long_side = max(width, height)
    scale_x = scale_y = 1.0
    if long_side > _MAX_SIDE:
        ratio = _MAX_SIDE / long_side
        resized = image.resize((max(1, int(width * ratio)), max(1, int(height * ratio))), Image.Resampling.BILINEAR)
        scale_x = width / resized.width
        scale_y = height / resized.height
        image = resized

    threshold = 0.25
    found: list[dict] = []
    predictor = _predictor()
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as handle:
        image.save(handle.name, format="PNG")
        path = handle.name
    try:
        started = predictor.handle_request(
            {"type": "start_session", "resource_path": path, "offload_video_to_cpu": True}
        )
        session_id = started["session_id"]
        try:
            for prompt in _prompts(mode):
                # A still image is one frame. add_prompt already returns that frame.
                # propagate_in_video then updates a video memory and crashes on Metal
                # when the frame actually contains objects.
                prompted = predictor.handle_request(
                    {
                        "type": "add_prompt",
                        "session_id": session_id,
                        "frame_index": 0,
                        "text": prompt,
                        "output_prob_thresh": threshold,
                    }
                )
                found.extend(
                    _packet(
                        mode,
                        prompt,
                        prompted.get("outputs") or {},
                        scale_x,
                        scale_y,
                        width,
                        height,
                        threshold,
                    )
                )
        finally:
            predictor.handle_request({"type": "close_session", "session_id": session_id})
    finally:
        Path(path).unlink(missing_ok=True)

    if mode == "satellite":
        area = width * height
        found = [
            det for det in found
            if (det["bbox"]["xmax"] - det["bbox"]["xmin"]) * (det["bbox"]["ymax"] - det["bbox"]["ymin"])
            <= 0.62 * area
        ]
    found = _nms(found, iou_threshold=0.6)
    found = _cap_per_class(found)
    elapsed = round(time.perf_counter() - start, 3)
    detections = []
    for index, det in enumerate(found):
        row = {
            "id": f"det_{index}",
            "label": det["label"],
            "confidence": det["confidence"],
            "bbox": det["bbox"],
        }
        if det.get("polygon"):
            row["polygon"] = det["polygon"]
        detections.append(row)
    logger.info("SAM 3.1 %s: %d objects in %.3fs", mode, len(detections), elapsed)
    return {
        "image_width": width,
        "image_height": height,
        "detections": detections,
        "processing_time_s": elapsed,
        "engine": "sam3.1",
    }


def _packet(mode, prompt, outputs, scale_x, scale_y, width, height, threshold) -> list[dict]:
    probs = _numpy(outputs.get("out_probs"))
    boxes = _numpy(outputs.get("out_boxes_xywh"))
    masks = _numpy(outputs.get("out_binary_masks"))
    if probs is None or len(probs) == 0:
        return []
    rows = []
    mask_h = int(masks.shape[-2]) if masks is not None and masks.ndim >= 2 else 0
    mask_w = int(masks.shape[-1]) if masks is not None and masks.ndim >= 2 else 0
    for index, score in enumerate(probs):
        confidence = float(score)
        if confidence < threshold:
            continue
        mask = masks[index] if masks is not None else None
        polygon = _outline(mask, scale_x, scale_y) if mask is not None else []
        if polygon:
            xs = [point[0] for point in polygon]
            ys = [point[1] for point in polygon]
            box = {"xmin": min(xs), "ymin": min(ys), "xmax": max(xs), "ymax": max(ys)}
        elif boxes is not None and mask_w and mask_h:
            x, y, w, h = (float(value) for value in boxes[index])
            box = {
                "xmin": x * mask_w * scale_x,
                "ymin": y * mask_h * scale_y,
                "xmax": (x + w) * mask_w * scale_x,
                "ymax": (y + h) * mask_h * scale_y,
            }
        else:
            continue
        box = {
            "xmin": max(0.0, min(float(width), box["xmin"])),
            "ymin": max(0.0, min(float(height), box["ymin"])),
            "xmax": max(0.0, min(float(width), box["xmax"])),
            "ymax": max(0.0, min(float(height), box["ymax"])),
        }
        if box["xmax"] - box["xmin"] < 2 or box["ymax"] - box["ymin"] < 2:
            continue
        rows.append({
            "label": _label(mode, prompt),
            "confidence": min(1.0, confidence),
            "bbox": box,
            "polygon": polygon or None,
        })
    return rows
