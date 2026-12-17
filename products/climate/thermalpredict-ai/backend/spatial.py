"""Compact, fully convolutional RGB to relative LWIR intensity model."""

import math

import torch
import torch.nn.functional as F
from torch import nn

FORMAT = "thermal-spatial-v1"
MAX_SIDE = 640


def block(cin, cout, stride=1):
    return nn.Sequential(
        nn.Conv2d(cin, cout, 3, stride, 1, bias=False), nn.GroupNorm(4, cout), nn.SiLU()
    )


class SpatialNet(nn.Module):
    """Context at 2, 4 and 8 pixel strides with a full-resolution RGB skip."""

    def __init__(self, vegetation=True):
        super().__init__()
        self.vegetation = vegetation
        channels = 4 if vegetation else 3
        self.near = nn.Sequential(block(channels, 16, 2), block(16, 16))
        self.mid = nn.Sequential(block(16, 24, 2), block(24, 24))
        self.far = nn.Sequential(block(24, 32, 2), block(32, 32), block(32, 32))
        self.fuse = block(16 + 24 + 32, 16)
        self.out = nn.Sequential(block(16 + channels, 12), nn.Conv2d(12, 2, 1))

    def forward(self, rgb):
        x = rgb * 2 - 1
        if self.vegetation:
            red, green, blue = rgb.chunk(3, dim=1)
            excess = (2 * green - red - blue) / (red + green + blue + 0.1)
            x = torch.cat([x, 4 * excess], 1)
        a = self.near(x)
        b = self.mid(a)
        c = self.far(b)
        context = self.fuse(
            torch.cat(
                [
                    a,
                    F.interpolate(b, size=a.shape[-2:]),
                    F.interpolate(c, size=a.shape[-2:]),
                ],
                1,
            )
        )
        high = F.interpolate(
            context, size=x.shape[-2:], mode="bilinear", align_corners=False
        )
        out = self.out(torch.cat([high, x], 1))
        return out[:, :1].sigmoid(), 0.01 + 0.49 * out[:, 1:].sigmoid()


def load_spatial(source, device):
    ckpt = torch.load(source, map_location="cpu", weights_only=True)
    if ckpt.get("format") != FORMAT:
        raise ValueError("Unsupported spatial checkpoint")
    model = SpatialNet(ckpt["vegetation"])
    model.load_state_dict(ckpt["weights"])
    scale = float(ckpt["scale"])
    if not math.isfinite(scale) or scale <= 0:
        raise ValueError("Invalid uncertainty calibration")
    model.palette = ckpt.get("palette", "WhiteHot")
    if model.palette not in ("WhiteHot", "IronRed"):
        raise ValueError("Unsupported training palette")
    model.scale = scale
    model.bounds = torch.tensor(ckpt["bounds"], dtype=torch.float32)
    if (
        model.bounds.shape != (2, 6)
        or not model.bounds.isfinite().all()
        or (model.bounds[0] > model.bounds[1]).any()
    ):
        raise ValueError("Invalid training bounds")
    return model.to(device).eval()


def image_stats(rgb):
    return torch.cat([rgb.mean((-2, -1)), rgb.std((-2, -1), correction=0)], 1)


def outside_domain(model, rgb):
    stats = image_stats(rgb)
    low, high = model.bounds.to(stats.device)
    return ((stats < low) | (stats > high)).any(1)
