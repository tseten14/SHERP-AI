"""GeoVision v1. BGR in [0,1]. Stride 8 anchor-free centers and stride 2 masks."""

import torch
from torch import nn
from torch.nn import functional as F

from .data import CLASSES, MASKS, WEATHER


def block(a, b, s=1):
    return nn.Sequential(
        nn.Conv2d(a, b, 3, s, 1, bias=False), nn.BatchNorm2d(b), nn.SiLU()
    )


class Pyramid(nn.Module):
    def __init__(self):
        super().__init__()
        self.s2 = block(3, 12, 2)
        self.s4 = nn.Sequential(block(12, 20, 2), block(20, 20))
        self.s8 = nn.Sequential(block(20, 32, 2), block(32, 32))
        self.s16 = nn.Sequential(block(32, 48, 2), block(48, 48), nn.Conv2d(48, 32, 1))

    def forward(self, x):
        a = self.s2(x)
        b = self.s4(a)
        c = self.s8(b)
        return a, b, c + F.interpolate(self.s16(c), scale_factor=2, mode="nearest")


class GeoVision(nn.Module):
    def __init__(self, separate=False):
        super().__init__()
        self.shared = Pyramid()
        self.object_encoder = Pyramid() if separate else None
        self.detector = nn.Sequential(
            block(32, 48), block(48, 48), nn.Conv2d(48, 5 + len(CLASSES), 1)
        )
        self.detector[-1].bias.data[0] = -4
        self.decode4 = block(52, 20)
        self.decode2 = nn.Sequential(
            block(32, 16), nn.Conv2d(16, len(MASKS) + 3 + 1, 1)
        )
        self.weather = nn.Sequential(
            nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Linear(32, len(WEATHER))
        )

    def forward(self, x):
        a, b, c = self.shared(x)
        det = self.detector(
            c if self.object_encoder is None else self.object_encoder(x)[2]
        )
        up = self.decode4(torch.cat([b, F.interpolate(c, scale_factor=2)], 1))
        dense = self.decode2(torch.cat([a, F.interpolate(up, scale_factor=2)], 1))
        return det, dense[:, :6], dense[:, 6:9], dense[:, 9].sigmoid(), self.weather(c)


def losses(outputs, targets):
    det, seg, lane, depth, weather = [a.float() for a in outputs]
    boxes, semantic, paint, near, sky = targets
    positive = boxes[:, 0].clamp_min(0)
    denom = positive.sum().clamp_min(1)
    p = det[:, 0].sigmoid()
    focal = (
        F.binary_cross_entropy_with_logits(det[:, 0], positive, reduction="none")
        * (positive - p).square()
    )
    obj = (focal * (boxes[:, 0] >= 0)).sum() / denom
    cls = F.cross_entropy(det[:, 5:], boxes[:, 1].long(), reduction="none")
    xy = F.smooth_l1_loss(
        det[:, 1:3].sigmoid(), boxes[:, 2:4], reduction="none", beta=0.15
    )
    wh = F.smooth_l1_loss(
        det[:, 3:5],
        (boxes[:, 4:6].clamp_min(0.001) * 8).log(),
        reduction="none",
        beta=0.2,
    )
    reg = ((cls + xy.sum(1) * 2 + wh.sum(1)) * positive).sum() / denom

    def masked_ce(logits, truth, weights):
        cost = F.cross_entropy(
            logits,
            truth.long(),
            weight=logits.new_tensor(weights),
            ignore_index=255,
            reduction="none",
        )
        return cost.sum() / (truth != 255).sum().clamp_min(1)

    sm = masked_ce(seg, semantic, [0.4, 1, 3, 9, 1, 5])
    ln = masked_ce(lane, paint, [0.25, 7, 7])
    d = ((depth - near).abs() * (near >= 0)).sum() / (near >= 0).sum().clamp_min(1)
    wc = F.binary_cross_entropy_with_logits(weather, sky.clamp_min(0), reduction="none")
    return torch.stack(
        [obj + reg, sm, ln, d, (wc * (sky >= 0)).sum() / (sky >= 0).sum().clamp_min(1)]
    )
