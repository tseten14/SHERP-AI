"""ThermalGen inference for the FastAPI demo.

Uses the preprocessing and postprocessing from
``backend/ml/ThermalGen/thermalgen_end_to_end.ipynb``.
Supported formats include
1) Hugging Face ``save_pretrained`` folders (``thermalgen_finetuned`` style),
2) Notebook fold checkpoints (``backend/ml/checkpoints/fold_*_best*.pt`` + optional ``refiner_fold_*.pt``).
3) Trained relative intensity models (``*.spatial.pt``).
"""

from __future__ import annotations

import base64
import csv
import io
import logging
import math
import os
import re
import sys
import threading
from dataclasses import dataclass
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from time import monotonic

import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision.transforms.functional as TF
from PIL import Image
from spatial import MAX_SIDE, load_spatial, outside_domain
from torchvision.transforms import InterpolationMode
BACKEND_ROOT = Path(__file__).resolve().parent
REPO_ROOT = BACKEND_ROOT.parent
# Prefer ``thermalgen_end_to_end`` Section 12 export; fall back to older v2 folder name.
_DEFAULT_CHECKPOINT_CANDIDATES = (
    (REPO_ROOT / "backend" / "ml" / "checkpoints" / "thermalgen_finetuned").resolve(),
    (REPO_ROOT / "backend" / "ml" / "checkpoints" / "thermalgen_v2_finetuned").resolve(),
    (REPO_ROOT / "ML" / "checkpoints" / "thermalgen_finetuned").resolve(),
    (REPO_ROOT / "ML" / "checkpoints" / "thermalgen_v2_finetuned").resolve(),
)
_DEFAULT_NOTEBOOK_CHECKPOINT_DIRS = (
    (REPO_ROOT / "backend" / "ml" / "checkpoints").resolve(),
    (REPO_ROOT / "checkpoints").resolve(),
)
_DEFAULT_FOLD_SUMMARY_CANDIDATES = (
    (REPO_ROOT / "backend" / "ml" / "artifacts" / "fold_metrics_summary.csv").resolve(),
    (REPO_ROOT / "artifacts" / "fold_metrics_summary.csv").resolve(),
)
_DEFAULT_META_SCALER_CANDIDATES = (
    (REPO_ROOT / "backend" / "ml" / "artifacts" / "meta_scaler.json").resolve(),
    (REPO_ROOT / "artifacts" / "meta_scaler.json").resolve(),
)
_DEFAULT_TRAIN_MANIFEST_CANDIDATES = (
    (REPO_ROOT / "backend" / "ml" / "artifacts" / "train_manifest_processed.csv").resolve(),
    (REPO_ROOT / "artifacts" / "train_manifest_processed.csv").resolve(),
)
_NUMERIC_META_COLS = [
    "lat_norm",
    "lng_norm",
    "temperature_2m",
    "relative_humidity_2m",
    "total_cloud_cover",
    "wind_speed_10m",
    "direct_radiation",
    "diffuse_radiation",
    "weather_code",
    "hour_sin",
    "hour_cos",
    "doy_sin",
    "doy_cos",
    "wind_dir_sin",
    "wind_dir_cos",
]
# Writable config dir for matplotlib (avoids ~/.matplotlib permission issues in some deploys)
_mpl_dir = BACKEND_ROOT / ".matplotlib-cache"
_mpl_dir.mkdir(exist_ok=True)
os.environ.setdefault("MPLCONFIGDIR", str(_mpl_dir))
_tg_default = REPO_ROOT / "backend" / "ml" / "ThermalGen"
if not _tg_default.is_dir():
    _tg_default = REPO_ROOT / "ML" / "ThermalGen"
THERMALGEN_ROOT = Path(os.environ.get("THERMALGEN_ROOT", _tg_default)).resolve()

if str(THERMALGEN_ROOT) not in sys.path:
    sys.path.insert(0, str(THERMALGEN_ROOT))

logger = logging.getLogger(__name__)
_lock = threading.Lock()
_lpips_lock = threading.Lock()
_logged_hub_fallback_reason = False
_retry_model_at = 0.0
_force_cpu = False

DATA_URL_RE = re.compile(r"^data:image/[^;]+;base64,", re.I)
MAX_IMAGE_BYTES = 15_000_000
MAX_BASE64_LENGTH = 4 * ((MAX_IMAGE_BYTES + 2) // 3)
MAX_IMAGE_PIXELS = 16_000_000
MODEL_RETRY_SECONDS = 30
IMAGE_FORMATS = ("JPEG", "PNG", "WEBP", "GIF", "BMP", "TIFF")


def _pick_device() -> str:
    forced = os.environ.get("THERMALGEN_DEVICE", "").strip().lower()
    if forced in ("cpu", "cuda", "mps"):
        return forced
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) is not None and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _strip_data_url(b64: str) -> str:
    s = b64.strip()
    return DATA_URL_RE.sub("", s)


class InvalidImage(ValueError):
    """Client input cannot be decoded or aligned."""


class ModelUnavailable(RuntimeError):
    """The ThermalGen checkpoint is temporarily unavailable."""


def _decode_pil(b64: str) -> Image.Image:
    encoded = _strip_data_url(b64)
    if len(encoded) > MAX_BASE64_LENGTH:
        raise InvalidImage("The image exceeds the supported file size.")
    try:
        raw = base64.b64decode(encoded, validate=True)
        with Image.open(io.BytesIO(raw), formats=IMAGE_FORMATS) as image:
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise InvalidImage("The image exceeds the supported resolution.")
            return image.convert("RGB")
    except InvalidImage:
        raise
    except Image.DecompressionBombError as exc:
        raise InvalidImage("The image exceeds the supported resolution.") from exc
    except (OSError, ValueError) as exc:
        raise InvalidImage("Supply a valid base64-encoded image.") from exc


def _letterbox_rgb_tensor(
    pil_rgb: Image.Image, side: int = 256
) -> tuple[torch.Tensor, int, int, int, int, int, int]:
    """Scale RGB to fit inside ``side``×``side``, pad with black, normalize like ThermalGen demo.

    Returns ``(chw, orig_w, orig_h, pad_x, pad_y, content_w, content_h)`` for inverse mapping.
    """
    ow, oh = pil_rgb.size
    scale = min(side / ow, side / oh)
    cw = max(1, int(round(ow * scale)))
    ch = max(1, int(round(oh * scale)))
    resized = pil_rgb.resize((cw, ch), Image.LANCZOS)
    canvas = Image.new("RGB", (side, side), (0, 0, 0))
    pad_x = (side - cw) // 2
    pad_y = (side - ch) // 2
    canvas.paste(resized, (pad_x, pad_y))
    t = TF.pil_to_tensor(canvas).float() / 255.0
    t = TF.normalize(t, mean=[0.5, 0.5, 0.5], std=[0.5, 0.5, 0.5])
    return t, ow, oh, pad_x, pad_y, cw, ch


def _uncrop_thermal_to_original(
    pred: torch.Tensor, pad_x: int, pad_y: int, cw: int, ch: int, oh: int, ow: int
) -> torch.Tensor:
    """Crop letterbox padding from model output and resize to original resolution (matches RGB FOV)."""
    _, _, h, w = pred.shape
    ex = min(pad_x + cw, w)
    ey = min(pad_y + ch, h)
    px, py = max(0, pad_x), max(0, pad_y)
    cropped = pred[:, :, py:ey, px:ex]
    if cropped.shape[-2] != ch or cropped.shape[-1] != cw:
        cropped = F.interpolate(cropped, size=(ch, cw), mode="bilinear", align_corners=False)
    return F.interpolate(cropped, size=(oh, ow), mode="bilinear", align_corners=False)


def _checkpoint_dir_has_weights(d: Path) -> bool:
    """True if ``d`` looks like a Hugging Face / PyTorchModelHubMixin save (not an empty folder)."""
    if not d.is_dir():
        return False
    for name in (
        "config.json",
        "model.safetensors",
        "pytorch_model.bin",
        "diffusion_pytorch_model.safetensors",
    ):
        if (d / name).is_file():
            return True
    for p in d.iterdir():
        if p.is_file() and p.suffix == ".safetensors":
            return True
    return False


def _default_local_checkpoint_dir() -> Path | None:
    for p in _DEFAULT_CHECKPOINT_CANDIDATES:
        if _checkpoint_dir_has_weights(p):
            return p
    return None


def _print_why_no_local_checkpoint() -> None:
    for p in _DEFAULT_CHECKPOINT_CANDIDATES:
        if _checkpoint_dir_has_weights(p):
            continue
        if not p.is_dir():
            print(f"[thermalpredict] No trained weights here (folder missing): {p}")
        else:
            print(f"[thermalpredict] No trained weights here (folder empty / wrong format): {p}")


def _parse_fold_from_checkpoint_path(p: Path) -> int | None:
    m = re.search(r"fold_(\d+)_best(?:_ft)?\.pt$", str(p))
    return int(m.group(1)) if m else None


def _read_best_checkpoint_from_summary(csv_path: Path) -> Path | None:
    if not csv_path.is_file():
        return None
    with csv_path.open("r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        return None

    metric_col = "best_composite_after_ft" if "best_composite_after_ft" in rows[0] else "best_composite"
    best_row = None
    best_key = (-float("inf"), -float("inf"))
    for row in rows:
        ckpt = (row.get("checkpoint_preferred") or row.get("checkpoint") or "").strip()
        if not ckpt:
            continue
        ckpt_path = Path(ckpt)
        if not ckpt_path.is_file():
            continue
        try:
            score = float(row.get(metric_col, "-inf"))
        except Exception:
            score = -float("inf")
        # Some summaries can have near-zero normalized composite scores;
        # use PSNR as a deterministic tiebreaker.
        try:
            psnr = float(row.get("psnr", "-inf"))
        except Exception:
            psnr = -float("inf")
        key = (score, psnr)
        if key > best_key:
            best_key = key
            best_row = row

    if best_row is None:
        return None
    out = Path((best_row.get("checkpoint_preferred") or best_row.get("checkpoint") or "").strip())
    return out if out.is_file() else None


def _read_preferred_checkpoints_from_summary(csv_path: Path) -> list[Path]:
    if not csv_path.is_file():
        return []
    with csv_path.open("r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    out: list[Path] = []
    seen = set()
    for row in rows:
        ckpt = (row.get("checkpoint_preferred") or row.get("checkpoint") or "").strip()
        if not ckpt:
            continue
        p = Path(ckpt)
        if not p.is_file():
            continue
        rp = str(p.resolve())
        if rp in seen:
            continue
        seen.add(rp)
        out.append(p)
    return out


def _default_local_notebook_checkpoint() -> Path | None:
    # 1) Preferred: notebook summary's checkpoint_preferred (base vs fine-tuned).
    for summary in _DEFAULT_FOLD_SUMMARY_CANDIDATES:
        from_summary = _read_best_checkpoint_from_summary(summary)
        if from_summary is not None:
            return from_summary

    # 2) Fallback: pick any fine-tuned fold checkpoint, else base fold checkpoint.
    for d in _DEFAULT_NOTEBOOK_CHECKPOINT_DIRS:
        if not d.is_dir():
            continue
        ft = sorted(d.glob("fold_*_best_ft.pt"))
        if ft:
            return ft[0]
        base = sorted(d.glob("fold_*_best.pt"))
        if base:
            return base[0]
    return None


def _find_matching_refiner_checkpoint(base_checkpoint: Path) -> Path | None:
    fold = _parse_fold_from_checkpoint_path(base_checkpoint)
    if fold is None:
        return None
    for d in _DEFAULT_NOTEBOOK_CHECKPOINT_DIRS:
        rp = d / f"refiner_fold_{fold}.pt"
        if rp.is_file():
            return rp
    return None


def _resolve_pretrained_source() -> tuple[str, str]:
    """Resolve model path: env override -> installed spatial -> local export -> folds -> hub.

    Returns ``(source_path_or_id, kind)`` where *kind* is one of:
    ``"env"``, ``"local"`` (HF-style save_pretrained dir), ``"env_pt"``,
    ``"local_pt"``, ``"spatial"``, or ``"hub"``.
    """
    ckpt = os.environ.get("THERMALGEN_CHECKPOINT", "").strip()
    if ckpt.endswith(".spatial.pt"):
        return ckpt, "spatial"
    if ckpt and Path(ckpt).is_dir():
        return ckpt, "env"
    if ckpt and Path(ckpt).is_file() and ckpt.endswith(".pt"):
        return ckpt, "env_pt"
    ignore_local = os.environ.get("THERMALGEN_IGNORE_LOCAL_CHECKPOINT", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )
    if not ignore_local:
        # Opt-in install location. Training writes runs elsewhere.
        spatial = BACKEND_ROOT / "ml" / "checkpoints" / "segfly.spatial.pt"
        if spatial.is_file():
            return str(spatial), "spatial"
        p = _default_local_checkpoint_dir()
        if p is not None:
            return str(p), "local"
        pt = _default_local_notebook_checkpoint()
        if pt is not None:
            return str(pt), "local_pt"
    hub = os.environ.get("THERMALGEN_MODEL_ID", "xjh19972/ThermalGen-L-2-concat").strip() or "xjh19972/ThermalGen-L-2-concat"
    if not ignore_local:
        global _logged_hub_fallback_reason
        if not _logged_hub_fallback_reason:
            _print_why_no_local_checkpoint()
            print(
                "[thermalpredict] Using Hugging Face default — after notebook Section 12 `save_pretrained`, "
                "restart uvicorn so backend/ml/checkpoints/thermalgen_finetuned is picked up."
            )
            _logged_hub_fallback_reason = True
    return hub, "hub"


_meta_scaler_cache: dict | None = None
_lat_lng_norm_stats_cache: tuple[float, float, float, float] | None = None


class _ConvBlock(nn.Module):
    def __init__(self, cin: int, cout: int):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(cin, cout, 3, padding=1),
            nn.BatchNorm2d(cout),
            nn.SiLU(inplace=True),
            nn.Conv2d(cout, cout, 3, padding=1),
            nn.BatchNorm2d(cout),
            nn.SiLU(inplace=True),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


class _MetadataAdapter(nn.Module):
    def __init__(self, meta_dim: int, emb_dim: int, hidden_meta: int, hidden_emb: int, cond_dim: int):
        super().__init__()
        self.meta_mlp = nn.Sequential(
            nn.Linear(meta_dim, hidden_meta),
            nn.ReLU(inplace=True),
            nn.Linear(hidden_meta, hidden_meta),
            nn.ReLU(inplace=True),
        )
        self.emb_mlp = nn.Sequential(
            nn.Linear(emb_dim, hidden_emb),
            nn.ReLU(inplace=True),
            nn.Linear(hidden_emb, hidden_emb),
            nn.ReLU(inplace=True),
        )
        self.fuse = nn.Sequential(
            nn.Linear(hidden_meta + hidden_emb, cond_dim),
            nn.ReLU(inplace=True),
            nn.Linear(cond_dim, cond_dim),
        )

    def forward(self, meta_vec: torch.Tensor, emb_vec: torch.Tensor) -> torch.Tensor:
        return self.fuse(torch.cat([self.meta_mlp(meta_vec), self.emb_mlp(emb_vec)], dim=1))


class _FiLM(nn.Module):
    def __init__(self, cond_dim: int, channels: int):
        super().__init__()
        self.to_gamma = nn.Linear(cond_dim, channels)
        self.to_beta = nn.Linear(cond_dim, channels)

    def forward(self, feat: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        g = self.to_gamma(cond).unsqueeze(-1).unsqueeze(-1)
        b = self.to_beta(cond).unsqueeze(-1).unsqueeze(-1)
        return feat * (1 + g) + b


class _SelfAttention2d(nn.Module):
    def __init__(self, channels: int, num_heads: int = 4):
        super().__init__()
        self.norm = nn.GroupNorm(8, channels)
        self.attn = nn.MultiheadAttention(channels, num_heads, batch_first=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        b, c, h, w = x.shape
        residual = x
        x_norm = self.norm(x)
        seq = x_norm.reshape(b, c, h * w).permute(0, 2, 1)
        out, _ = self.attn(seq, seq, seq)
        out = out.permute(0, 2, 1).reshape(b, c, h, w)
        return residual + out


class _FallbackConditionalUNet(nn.Module):
    def __init__(self, meta_dim: int, emb_dim: int, hidden_meta: int, hidden_emb: int, cond_dim: int):
        super().__init__()
        self.adapter = _MetadataAdapter(meta_dim, emb_dim, hidden_meta, hidden_emb, cond_dim)
        self.enc1 = _ConvBlock(3, 32)
        self.enc2 = _ConvBlock(32, 64)
        self.enc3 = _ConvBlock(64, 128)
        self.pool = nn.MaxPool2d(2)
        # Detect architecture from checkpoint: 4-level (new) vs 3-level (old)
        self._has_enc4 = False
        self.head = nn.Conv2d(32, 1, kernel_size=1)

    @classmethod
    def from_state_dict_dims(cls, meta_dim, emb_dim, hidden_meta, hidden_emb, cond_dim, state):
        has_enc4 = "enc4.net.0.weight" in state
        bottleneck_ch = int(state["bottleneck.net.0.weight"].shape[0])
        film_ch = bottleneck_ch
        obj = cls.__new__(cls)
        nn.Module.__init__(obj)
        obj.adapter = _MetadataAdapter(meta_dim, emb_dim, hidden_meta, hidden_emb, cond_dim)
        obj.enc1 = _ConvBlock(3, 32)
        obj.enc2 = _ConvBlock(32, 64)
        obj.enc3 = _ConvBlock(64, 128)
        obj.pool = nn.MaxPool2d(2)
        obj._has_enc4 = has_enc4
        if has_enc4:
            obj.enc4 = _ConvBlock(128, 256)
            obj.bottleneck = _ConvBlock(256, bottleneck_ch)
            if "bottle_attn.norm.weight" in state:
                obj.bottle_attn = _SelfAttention2d(bottleneck_ch)
            else:
                obj.bottle_attn = None
            obj.film = _FiLM(cond_dim, film_ch)
            obj.up3 = nn.ConvTranspose2d(bottleneck_ch, 256, kernel_size=2, stride=2)
            obj.dec3 = _ConvBlock(512, 256)
            obj.up2 = nn.ConvTranspose2d(256, 128, kernel_size=2, stride=2)
            obj.dec2 = _ConvBlock(256, 128)
        else:
            obj.bottleneck = _ConvBlock(128, bottleneck_ch)
            obj.bottle_attn = None
            obj.film = _FiLM(cond_dim, film_ch)
            obj.up2 = nn.ConvTranspose2d(bottleneck_ch, 128, kernel_size=2, stride=2)
            obj.dec2 = _ConvBlock(256, 128)
        obj.up1 = nn.ConvTranspose2d(128, 64, kernel_size=2, stride=2)
        obj.dec1 = _ConvBlock(128, 64)
        obj.up0 = nn.ConvTranspose2d(64, 32, kernel_size=2, stride=2)
        obj.dec0 = _ConvBlock(64, 32)
        obj.head = nn.Conv2d(32, 1, kernel_size=1)
        return obj

    def forward(self, rgb: torch.Tensor, meta_vec: torch.Tensor, emb_vec: torch.Tensor) -> torch.Tensor:
        cond = self.adapter(meta_vec, emb_vec)
        e1 = self.enc1(rgb)
        e2 = self.enc2(self.pool(e1))
        e3 = self.enc3(self.pool(e2))
        if self._has_enc4:
            e4 = self.enc4(self.pool(e3))
            b = self.bottleneck(self.pool(e4))
            if self.bottle_attn is not None:
                b = self.bottle_attn(b)
            b = self.film(b, cond)
            d3 = self.dec3(torch.cat([self.up3(b), e4], dim=1))
            d2 = self.dec2(torch.cat([self.up2(d3), e3], dim=1))
        else:
            b = self.film(self.bottleneck(self.pool(e3)), cond)
            d2 = self.dec2(torch.cat([self.up2(b), e3], dim=1))
        d1 = self.dec1(torch.cat([self.up1(d2), e2], dim=1))
        d0 = self.dec0(torch.cat([self.up0(d1), e1], dim=1))
        return torch.sigmoid(self.head(d0))


class _ResidualRefiner(nn.Module):
    def __init__(self, cond_dim: int):
        super().__init__()
        self.cond_mlp = nn.Sequential(
            nn.Linear(cond_dim, 32),
            nn.ReLU(inplace=True),
            nn.Linear(32, 32),
            nn.ReLU(inplace=True),
        )
        self.conv = nn.Sequential(
            nn.Conv2d(3 + 1 + 32, 64, 3, padding=1),
            nn.ReLU(inplace=True),
            nn.Conv2d(64, 32, 3, padding=1),
            nn.ReLU(inplace=True),
            nn.Conv2d(32, 1, 3, padding=1),
        )

    def forward(self, rgb: torch.Tensor, base_pred: torch.Tensor, cond_vec: torch.Tensor) -> torch.Tensor:
        b, _, h, w = base_pred.shape
        cond = self.cond_mlp(cond_vec).unsqueeze(-1).unsqueeze(-1).expand(b, -1, h, w)
        x = torch.cat([rgb, base_pred, cond], dim=1)
        residual = self.conv(x)
        return torch.clamp(base_pred + 0.1 * residual, 0, 1)


class _NotebookPTMember:
    def __init__(self, model: _FallbackConditionalUNet, refiner: _ResidualRefiner | None, checkpoint_path: Path):
        self.model = model
        self.refiner = refiner
        self.checkpoint_path = checkpoint_path


class _NotebookPTRuntime:
    def __init__(self, members: list[_NotebookPTMember], meta_dim: int, emb_dim: int, device: str):
        self.members = members
        self.meta_dim = meta_dim
        self.emb_dim = emb_dim
        self.device = device

    @torch.no_grad()
    def _predict_member(self, member: _NotebookPTMember, rgb: torch.Tensor, meta: torch.Tensor, emb: torch.Tensor) -> torch.Tensor:
        base = member.model(rgb, meta, emb)
        if member.refiner is None:
            return torch.clamp(base, 0, 1)
        cond = member.model.adapter(meta, emb)
        out = member.refiner(rgb, base, cond)
        return torch.clamp(out, 0, 1)

    @torch.no_grad()
    def predict(self, rgb: torch.Tensor, metadata: dict | None = None) -> torch.Tensor:
        bs = rgb.shape[0]
        use_metadata = os.environ.get("THERMALGEN_PT_USE_METADATA", "0").strip().lower() in ("1", "true", "yes")
        if use_metadata and metadata:
            meta_vec = _build_metadata_vector(metadata, self.meta_dim)
        else:
            meta_vec = [0.0] * self.meta_dim
        meta = torch.tensor(meta_vec, dtype=rgb.dtype, device=self.device).unsqueeze(0).expand(bs, -1).contiguous()
        emb = torch.zeros(bs, self.emb_dim, dtype=rgb.dtype, device=self.device)

        use_tta = os.environ.get("THERMALGEN_PT_TTA", "0").strip().lower() in ("1", "true", "yes")
        member_preds = []
        for m in self.members:
            pred = self._predict_member(m, rgb, meta, emb)
            if use_tta:
                rgb_flip = torch.flip(rgb, dims=[3])
                pred_flip = self._predict_member(m, rgb_flip, meta, emb)
                pred_flip = torch.flip(pred_flip, dims=[3])
                pred = 0.5 * (pred + pred_flip)
            member_preds.append(pred)
        return torch.mean(torch.stack(member_preds, dim=0), dim=0)


def _safe_float(x, default: float = 0.0) -> float:
    try:
        v = float(x)
        if v != v or v == float("inf") or v == float("-inf"):
            return default
        return v
    except Exception:
        return default


def _load_meta_scaler() -> dict:
    global _meta_scaler_cache
    if _meta_scaler_cache is not None:
        return _meta_scaler_cache
    for p in _DEFAULT_META_SCALER_CANDIDATES:
        if p.is_file():
            import json
            try:
                _meta_scaler_cache = json.loads(p.read_text(encoding="utf-8"))
                return _meta_scaler_cache
            except Exception:
                pass
    _meta_scaler_cache = {}
    return _meta_scaler_cache


def _load_lat_lng_norm_stats() -> tuple[float, float, float, float]:
    global _lat_lng_norm_stats_cache
    if _lat_lng_norm_stats_cache is not None:
        return _lat_lng_norm_stats_cache
    lat_vals: list[float] = []
    lng_vals: list[float] = []
    for p in _DEFAULT_TRAIN_MANIFEST_CANDIDATES:
        if not p.is_file():
            continue
        try:
            with p.open("r", encoding="utf-8", newline="") as f:
                for row in csv.DictReader(f):
                    lat_vals.append(_safe_float(row.get("lat"), 0.0))
                    lng_vals.append(_safe_float(row.get("lng"), 0.0))
        except Exception:
            continue
        if lat_vals and lng_vals:
            break
    if not lat_vals or not lng_vals:
        _lat_lng_norm_stats_cache = (0.0, 1.0, 0.0, 1.0)
        return _lat_lng_norm_stats_cache
    lat_m = sum(lat_vals) / len(lat_vals)
    lng_m = sum(lng_vals) / len(lng_vals)
    lat_var = sum((x - lat_m) ** 2 for x in lat_vals) / max(1, len(lat_vals))
    lng_var = sum((x - lng_m) ** 2 for x in lng_vals) / max(1, len(lng_vals))
    lat_s = max(1e-6, lat_var ** 0.5)
    lng_s = max(1e-6, lng_var ** 0.5)
    _lat_lng_norm_stats_cache = (lat_m, lat_s, lng_m, lng_s)
    return _lat_lng_norm_stats_cache


def _scale_feature(name: str, raw_value: float, scaler: dict) -> float:
    spec = scaler.get(name, {})
    mean = _safe_float(spec.get("mean"), 0.0)
    std = max(1e-6, abs(_safe_float(spec.get("std"), 1.0)))
    return (raw_value - mean) / std


def _build_metadata_vector(metadata: dict | None, expected_dim: int) -> list[float]:
    # Match notebook NUMERIC_META_COLS order as closely as possible.
    scaler = _load_meta_scaler()
    m = metadata if isinstance(metadata, dict) else {}
    weather = m.get("weather", {}) if isinstance(m.get("weather"), dict) else {}
    lat = _safe_float(m.get("lat"), 0.0)
    lng = _safe_float(m.get("lng"), 0.0)
    temp = _safe_float(weather.get("temp"), _safe_float(scaler.get("temperature_2m", {}).get("mean"), 0.0))
    humidity = _safe_float(weather.get("humidity"), _safe_float(scaler.get("relative_humidity_2m", {}).get("mean"), 0.0))
    cloud = _safe_float(weather.get("cloud_cover"), _safe_float(scaler.get("total_cloud_cover", {}).get("mean"), 0.0))
    windspeed = _safe_float(weather.get("windspeed"), _safe_float(scaler.get("wind_speed_10m", {}).get("mean"), 0.0))
    wind_dir_deg = _safe_float(weather.get("wind_dir"), 180.0)
    direct_rad = _safe_float(weather.get("radiation"), _safe_float(scaler.get("direct_radiation", {}).get("mean"), 0.0))
    diffuse_rad = _safe_float(weather.get("diffuse_radiation"), _safe_float(scaler.get("diffuse_radiation", {}).get("mean"), 0.0))
    weather_code = _safe_float(weather.get("weather_code"), _safe_float(scaler.get("weather_code", {}).get("mean"), 0.0))

    ts = m.get("timestamp")
    dt = None
    if isinstance(ts, str) and ts.strip():
        ts_n = ts.strip().replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(ts_n)
        except Exception:
            dt = None
    if dt is None:
        dt = datetime.utcnow()
    hour = float(dt.hour)
    doy = float(dt.timetuple().tm_yday)

    import math
    hour_sin = math.sin(2 * math.pi * hour / 24.0)
    hour_cos = math.cos(2 * math.pi * hour / 24.0)
    doy_sin = math.sin(2 * math.pi * doy / 365.0)
    doy_cos = math.cos(2 * math.pi * doy / 365.0)
    wind_dir_sin = math.sin(2 * math.pi * wind_dir_deg / 360.0)
    wind_dir_cos = math.cos(2 * math.pi * wind_dir_deg / 360.0)

    lat_m, lat_s, lng_m, lng_s = _load_lat_lng_norm_stats()
    lat_norm = (lat - lat_m) / lat_s
    lng_norm = (lng - lng_m) / lng_s

    raw = {
        "lat_norm": lat_norm,
        "lng_norm": lng_norm,
        "temperature_2m": temp,
        "relative_humidity_2m": humidity,
        "total_cloud_cover": cloud,
        "wind_speed_10m": windspeed,
        "direct_radiation": direct_rad,
        "diffuse_radiation": diffuse_rad,
        "weather_code": weather_code,
        "hour_sin": hour_sin,
        "hour_cos": hour_cos,
        "doy_sin": doy_sin,
        "doy_cos": doy_cos,
        "wind_dir_sin": wind_dir_sin,
        "wind_dir_cos": wind_dir_cos,
    }

    vec = []
    for k in _NUMERIC_META_COLS:
        if k in ("lat_norm", "lng_norm"):
            vec.append(_safe_float(raw[k], 0.0))
        else:
            vec.append(_scale_feature(k, _safe_float(raw[k], 0.0), scaler))

    if expected_dim <= len(vec):
        return vec[:expected_dim]
    return vec + [0.0] * (expected_dim - len(vec))


def _load_notebook_pt_runtime(checkpoint_path: Path, device: str) -> _NotebookPTRuntime:
    use_ensemble = os.environ.get("THERMALGEN_PT_ENSEMBLE", "1").strip().lower() not in ("0", "false", "no")
    all_candidates: list[Path] = []
    if use_ensemble:
        for summary in _DEFAULT_FOLD_SUMMARY_CANDIDATES:
            all_candidates.extend(_read_preferred_checkpoints_from_summary(summary))
    if not all_candidates:
        all_candidates = [checkpoint_path]
    # Keep order stable while removing duplicates.
    uniq: list[Path] = []
    seen = set()
    for p in all_candidates:
        rp = str(p.resolve())
        if rp in seen:
            continue
        seen.add(rp)
        uniq.append(p)

    members: list[_NotebookPTMember] = []
    meta_dim = emb_dim = hidden_meta = hidden_emb = cond_dim = None

    for cp in uniq:
        ckpt_obj = torch.load(cp, map_location=device, weights_only=True)
        state = ckpt_obj["model_state"] if isinstance(ckpt_obj, dict) and "model_state" in ckpt_obj else ckpt_obj
        cur_meta_w = state["adapter.meta_mlp.0.weight"]
        cur_emb_w = state["adapter.emb_mlp.0.weight"]
        cur_fuse_w = state["adapter.fuse.0.weight"]
        cur_dims = (
            int(cur_meta_w.shape[1]),
            int(cur_emb_w.shape[1]),
            int(cur_meta_w.shape[0]),
            int(cur_emb_w.shape[0]),
            int(cur_fuse_w.shape[0]),
        )
        if meta_dim is None:
            meta_dim, emb_dim, hidden_meta, hidden_emb, cond_dim = cur_dims
        elif cur_dims != (meta_dim, emb_dim, hidden_meta, hidden_emb, cond_dim):
            print(f"[thermalpredict] Skipping incompatible checkpoint in ensemble: {cp}")
            continue

        model = _FallbackConditionalUNet.from_state_dict_dims(
            meta_dim=meta_dim,
            emb_dim=emb_dim,
            hidden_meta=hidden_meta,
            hidden_emb=hidden_emb,
            cond_dim=cond_dim,
            state=state,
        ).to(device)
        model.load_state_dict(state, strict=True)
        model.eval()

        refiner = None
        refiner_path = _find_matching_refiner_checkpoint(cp)
        if refiner_path is not None:
            ref_state_obj = torch.load(refiner_path, map_location=device, weights_only=True)
            ref_state = ref_state_obj.get("state_dict", ref_state_obj) if isinstance(ref_state_obj, dict) else ref_state_obj
            refiner = _ResidualRefiner(cond_dim=cond_dim).to(device)
            refiner.load_state_dict(ref_state, strict=True)
            refiner.eval()
            print(f"[thermalpredict] Loaded refiner checkpoint: {refiner_path}")

        members.append(_NotebookPTMember(model=model, refiner=refiner, checkpoint_path=cp))

    if not members or meta_dim is None or emb_dim is None:
        raise RuntimeError(f"Could not load any notebook checkpoints from {checkpoint_path}")

    mode = "ensemble" if len(members) > 1 else "single-checkpoint"
    print(f"[thermalpredict] Notebook PT inference mode: {mode} ({len(members)} member)")
    return _NotebookPTRuntime(members=members, meta_dim=meta_dim, emb_dim=emb_dim, device=device)


@dataclass(frozen=True)
class _LoadedModel:
    source: str
    kind: str
    device: str
    network: nn.Module | None = None
    notebook: _NotebookPTRuntime | None = None


_model: _LoadedModel | None = None


def _load_model(source: str, kind: str, device: str) -> _LoadedModel:
    if device == "mps" and not torch.backends.mps.is_available():
        raise RuntimeError("The requested MPS device is unavailable")
    if device == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("The requested CUDA device is unavailable")
    if kind == "spatial":
        return _LoadedModel(source, kind, device, network=load_spatial(source, device))
    if kind in ("local_pt", "env_pt"):
        notebook = _load_notebook_pt_runtime(Path(source), device)
        return _LoadedModel(source, kind, device, notebook=notebook)
    from thermalgen_demo import ThermalGenSIT

    network = ThermalGenSIT.from_pretrained(source).to(device).eval()
    return _LoadedModel(source, kind, device, network=network)


def _get_model(*, after_mps_error: _LoadedModel | None = None) -> _LoadedModel:
    global _model, _retry_model_at, _force_cpu
    with _lock:
        # Replace only the failed runtime. Concurrent requests may have already loaded CPU.
        if after_mps_error is not None and _model is after_mps_error:
            _force_cpu = True
            _model = None
        if _model is not None:
            return _model
        if monotonic() < _retry_model_at:
            raise ModelUnavailable
        device = "cpu" if _force_cpu else _pick_device()
        try:
            source, kind = _resolve_pretrained_source()
            _model = _load_model(source, kind, device)
        except Exception as exc:
            _retry_model_at = monotonic() + MODEL_RETRY_SECONDS
            logger.warning("ThermalGen model load failed on %s (%s)", device, type(exc).__name__)
            raise ModelUnavailable from exc
        _retry_model_at = 0.0
        logger.info("ThermalGen model ready on %s (source: %s)", device, kind)
        return _model


def get_model_info() -> dict:
    """Return status information about the currently loaded model."""
    model = _model
    if model is not None:
        return {"loaded": True, "source": model.source, "kind": model.kind, "device": model.device}
    source, kind = _resolve_pretrained_source()
    return {
        "loaded": False,
        "source": source,
        "kind": kind,
        "device": "cpu" if _force_cpu else _pick_device(),
    }


def _tensor_from_grayscale_pil(pil_l: Image.Image, size: tuple[int, int], device: str) -> torch.Tensor:
    """Float tensor [1, 1, H, W] in [0, 1]."""
    t = TF.pil_to_tensor(pil_l).float() / 255.0
    t = TF.resize(t, list(size), interpolation=InterpolationMode.BILINEAR, antialias=True)
    return t.unsqueeze(0).to(device)


@lru_cache(maxsize=3)
def _lpips_metric(device: str):
    from torchmetrics.image.lpip import LearnedPerceptualImagePatchSimilarity

    return LearnedPerceptualImagePatchSimilarity(net_type="alex", normalize=True).to(device).eval()


def _maybe_metrics(
    pred: torch.Tensor, ground_truth_b64: str | None, device: str
) -> tuple[float | None, float | None, float | None]:
    if not ground_truth_b64:
        return None, None, None
    gt_rgb = _decode_pil(ground_truth_b64)
    _, _, h, w = pred.shape
    if gt_rgb.size != (w, h):
        raise InvalidImage(f"Reference must match the source image dimensions ({w} × {h} pixels).")
    gt_l = gt_rgb.convert("L")
    from torchmetrics.image import PeakSignalNoiseRatio, StructuralSimilarityIndexMeasure

    target = _tensor_from_grayscale_pil(gt_l, (h, w), device)

    p = pred.detach()
    if p.shape[1] == 3 and target.shape[1] == 1:
        target = target.repeat(1, 3, 1, 1)
    elif p.shape[1] == 1 and target.shape[1] == 1:
        pass
    elif p.shape[1] == 3 and target.shape[1] == 3:
        pass
    else:
        if p.shape[1] == 3:
            target = target.repeat(1, 3, 1, 1)
        else:
            p = p[:, :1, :, :]

    psnr_m = PeakSignalNoiseRatio(data_range=1.0).to(device)
    psnr_m.update(p, target)
    psnr_v = float(psnr_m.compute())

    ssim_v = None
    if min(h, w) >= 11:
        ssim_m = StructuralSimilarityIndexMeasure(data_range=1.0).to(device)
        ssim_v = float(ssim_m(p, target))

    lpips_v = None
    if min(h, w) >= 64:
        rgb_pred = p.expand(-1, 3, -1, -1)
        rgb_target = target.expand(-1, 3, -1, -1)
        # TorchMetrics accumulates state. Serialize use of the cached network
        # and clear scores between requests.
        with _lpips_lock, torch.no_grad():
            metric = _lpips_metric(device)
            try:
                lpips_v = float(metric(rgb_pred, rgb_target))
            finally:
                metric.reset()

    return tuple(value if value is not None and math.isfinite(value) else None
                 for value in (psnr_v, ssim_v, lpips_v))


def evaluate_images(predicted_b64: str, reference_b64: str) -> dict:
    predicted = _decode_pil(predicted_b64).convert("L")
    tensor = TF.pil_to_tensor(predicted).float().unsqueeze(0) / 255.0
    psnr, ssim, lpips = _maybe_metrics(tensor, reference_b64, "cpu")
    return {"psnr": psnr, "ssim": ssim, "lpips": lpips}


def _grayscale_01_to_rgb_pil(thermal_chw: torch.Tensor, cmap_name: str, normalize: bool = False) -> Image.Image:
    """Single-channel (or mean of RGB) intensity in [0,1] → RGB uint8 PIL (false-color thermal)."""
    import matplotlib.pyplot as plt
    import numpy as np

    if thermal_chw.dim() != 3:
        raise ValueError("expected CHW tensor")
    if thermal_chw.shape[0] >= 3:
        g = thermal_chw[:3].mean(dim=0)
    else:
        g = thermal_chw[0]
    arr = g.detach().float().cpu().clamp(0, 1).numpy()
    if normalize:
        lo, hi = float(np.percentile(arr, 1)), float(np.percentile(arr, 99))
        if hi - lo > 1e-6:
            arr = (arr - lo) / (hi - lo)
        arr = np.clip(arr, 0, 1)
    cmap = plt.get_cmap(cmap_name)
    rgba = cmap(arr)
    rgb = (rgba[..., :3] * 255.0).clip(0, 255).astype("uint8")
    return Image.fromarray(rgb, mode="RGB")


def _is_mps_float64_error(exc: BaseException) -> bool:
    msg = str(exc).lower()
    return "float64" in msg and ("mps" in msg or "metal" in msg)


def _encode_png(image: Image.Image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG", compress_level=1)
    return base64.b64encode(buf.getvalue()).decode("ascii")


@torch.inference_mode()
def _predict_spatial(model: _LoadedModel, image: Image.Image, reference: str | None, cmap: str) -> dict:
    import matplotlib
    import numpy as np

    w, h = image.size
    factor = min(1., MAX_SIDE / max(w, h))
    size = (max(1, round(w * factor)), max(1, round(h * factor)))
    rgb = TF.pil_to_tensor(image.resize(size, Image.Resampling.LANCZOS))
    rgb = rgb.unsqueeze(0).to(model.device).float() / 255
    network = model.network
    prediction, scale = network(rgb)
    # Only the learned grid has independent estimates. Return the original
    # dimensions for co-registered inspection, downloads and reference metrics.
    def restore(tensor):
        if size != (w, h):
            tensor = F.interpolate(tensor, (h, w), mode="bilinear", align_corners=False)
        return tensor.clamp(0, 1)

    def grayscale(tensor):
        return Image.fromarray((tensor[0, 0] * 255).round().byte().cpu().numpy())

    pred = restore(prediction)
    intensity = grayscale(pred)
    # Score exactly the bytes served to the inspector and /api/evaluate.
    metrics = (None, None, None)
    if reference:
        delivered = _tensor_from_grayscale_pil(intensity, (h, w), model.device)
        metrics = _maybe_metrics(delivered, reference, model.device)
    psnr, ssim, lpips = metrics
    radius = grayscale(restore(scale * network.scale))
    # Use a palette lookup to avoid materializing a full float64 RGBA raster.
    palette = matplotlib.colormaps[cmap](np.arange(256), bytes=True)[:, :3]
    color = intensity.copy()
    color.putpalette(palette.tobytes())
    return {
        "thermal_image": _encode_png(color.convert("RGB")),
        "intensity_png": _encode_png(intensity),
        "interval_radius_png": _encode_png(radius),
        "raster": {
            "width": w, "height": h, "kind": "predicted", "units": "relative intensity",
            "grid_size": max(size), "grid_width": size[0], "grid_height": size[1],
            "colormap": cmap, "display_stretch": "fixed 0–255",
            "model": Path(model.source).name, "temperature_calibration": None,
            "training_palette": network.palette,
            "outside_training_range": bool(outside_domain(network, rgb).item()),
        },
        "psnr": psnr, "ssim": ssim, "lpips": lpips,
    }


def _predict_once(
    model: _LoadedModel, pil_rgb: Image.Image, ground_truth_thermal_b64: str | None, metadata: dict | None,
) -> dict:
    cmap = os.environ.get("THERMALGEN_COLORMAP", "inferno").strip().lower() or "inferno"
    if cmap not in ("inferno", "jet", "turbo", "magma", "plasma", "viridis"):
        cmap = "inferno"

    if model.kind == "spatial":
        return _predict_spatial(model, pil_rgb, ground_truth_thermal_b64, cmap)
    device = model.device
    rgb_chw, ow, oh, pad_x, pad_y, cw, ch = _letterbox_rgb_tensor(pil_rgb)
    rgb = rgb_chw.unsqueeze(0).to(device)

    with torch.no_grad():
        if model.notebook is not None:
            pred = model.notebook.predict(rgb, metadata=metadata)
        else:
            dataset_idx = int(os.environ.get("THERMALGEN_DATASET_IDX", "7"))
            ds_t = torch.full((1,), dataset_idx, dtype=torch.long, device=device)
            pred = model.network(rgb, ds_t)
            pred = pred * 0.5 + 0.5
            pred = torch.clamp(pred, 0, 1)

    pred = _uncrop_thermal_to_original(pred, pad_x, pad_y, cw, ch, oh, ow)

    psnr_v, ssim_v, lpips_v = _maybe_metrics(pred, ground_truth_thermal_b64, device)

    use_normalize = model.notebook is not None
    cpu_prediction = pred[0].detach().cpu()
    buf = io.BytesIO()
    thermal_pil = _grayscale_01_to_rgb_pil(cpu_prediction, cmap, normalize=use_normalize)
    thermal_pil.save(buf, format="PNG")
    out_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    intensity = cpu_prediction.float().mean(dim=0).clamp(0, 1)
    raw_buf = io.BytesIO()
    Image.fromarray((intensity * 255).round().to(torch.uint8).numpy()).save(raw_buf, format="PNG")
    return {
        "thermal_image": out_b64,
        "intensity_png": base64.b64encode(raw_buf.getvalue()).decode("ascii"),
        "raster": {
            "width": ow, "height": oh, "kind": "predicted", "units": "relative intensity",
            "grid_size": 256, "colormap": cmap,
            "display_stretch": "1st–99th percentile" if use_normalize else "fixed 0–1",
            "model": Path(model.source).name, "temperature_calibration": None,
        },
        "psnr": psnr_v,
        "ssim": ssim_v,
        "lpips": lpips_v,
    }


def predict_rgb_to_thermal(
    image_b64: str, ground_truth_thermal_b64: str | None = None, metadata: dict | None = None
) -> dict:
    pil_rgb = _decode_pil(image_b64)
    model = _get_model()
    try:
        return _predict_once(model, pil_rgb, ground_truth_thermal_b64, metadata)
    except RuntimeError as e:
        if model.device == "mps" and _is_mps_float64_error(e):
            cpu_model = _get_model(after_mps_error=model)
            return _predict_once(cpu_model, pil_rgb, ground_truth_thermal_b64, metadata)
        raise
