"""Retrospective measurements. All image geometry is display-space."""

import math
from collections import deque

import cv2
import numpy as np
from pydantic import BaseModel, ConfigDict, Field


class Camera(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    focal_px: float = Field(gt=10, le=20000)
    height_m: float = Field(gt=0.2, lt=5)
    pitch_deg: float = Field(ge=-15, le=30)
    center_fraction: float = Field(default=0.5, ge=0.2, le=0.8)


def ground(camera, box, w, h):
    if not camera or box[3] >= h - 2 or box[0] <= 1 or box[2] >= w - 1:
        return None
    x, _y, r, b = box
    pitch = math.radians(camera.pitch_deg)
    theta = pitch + math.atan((b - h / 2) / camera.focal_px)
    if not 0.03 < theta < 1.3:
        return None
    distance = camera.height_m / math.tan(theta)
    lateral = (
        ((x + r) / 2 - camera.center_fraction * w)
        * (distance * math.cos(pitch) + camera.height_m * math.sin(pitch))
        / camera.focal_px
    )
    return lateral, distance


def fit(points):
    data = np.asarray(points, float)
    if (
        len(data) < 4
        or data[-1, 0] - data[0, 0] < 0.3
        or np.diff(data[:, 0]).max() > 0.35
    ):
        return None
    times = data[:, 0] - data[-1, 0]
    design = np.column_stack((times, np.ones(len(data))))
    velocity, base = np.linalg.lstsq(design, data[:, 1:], rcond=None)[0]
    residual = np.sqrt(
        np.mean((base + times[:, None] * velocity - data[:, 1:]) ** 2, axis=0)
    )
    return base, velocity, residual


def forecast(points, horizon=0.5):
    state = fit(points)
    if state is None:
        return None
    base, velocity, error = state
    return {
        "horizon_s": horizon,
        "fit_center_px": base.round(2).tolist(),
        "center_px": (base + horizon * velocity).round(2).tolist(),
        "fit_rmse_px": error.round(2).tolist(),
        "quality": "linear image extrapolation, camera motion included",
    }


def closing(points):
    state = fit(points)
    if state is None:
        return None
    (x, z), (vx, vz), (sx, sz) = state
    if (
        z <= 0
        or z > 65
        or abs(x) > 1.1
        or vz >= -0.8
        or sx > 0.25
        or sz > max(0.4, 0.04 * z)
    ):
        return None
    seconds = -z / vz
    if not 0.05 < seconds <= 6 or abs(x + seconds * vx) > 1.1:
        return None
    return {
        "ttc_s": round(float(seconds), 2),
        "closing_mps": round(float(-vz), 2),
        "quality": "conditional on fixed velocities and flat road",
    }


def lateral_offset(lines, w, camera):
    if len(lines) != 2:
        return None
    a, b = lines
    last = min(a.points[-1][1], b.points[-1][1])
    if last <= max(a.points[0][1], b.points[0][1]):
        return None
    left, right = [
        float(np.interp(last, *np.array(line.points).T[::-1])) for line in (a, b)
    ]
    if right - left < w * 0.18:
        return None
    return (w * (camera.center_fraction if camera else 0.5) - (left + right) * 0.5) / (
        right - left
    )


class Lamps:
    def __init__(self):
        self.history = deque()

    def update(self, image, t):
        h, w = image.shape[:2]
        if w < 32 or h < 18:
            return "unknown"
        thumb = cv2.resize(image, (48, 24)).astype(float)
        red = thumb[:, :, 2]
        excess = red - np.maximum(thumb[:, :, 1], thumb[:, :, 0])
        brightness = np.median(thumb)
        levels = [
            np.percentile(excess[7:20, s], 95) for s in (slice(0, 18), slice(30, 48))
        ]
        if self.history and t - self.history[-1][0] > 0.35:
            self.history.clear()
        self.history.append([t, *levels, brightness])
        while self.history[0][0] < t - 3:
            self.history.popleft()
        if t - self.history[0][0] < 0.5:
            return "unknown"
        data = np.array(self.history)
        if np.ptp(data[:, 3]) > 45:
            return "unknown"
        active = data[:, 1:3] - np.percentile(data[:, 1:3], 10, axis=0) > 50
        if active[-2:].all():
            return "paired red brightening"
        for i, name in enumerate(("left image blink", "right image blink")):
            starts = data[1:, 0][np.diff(active[:, i].astype(int)) == 1]
            if (
                len(starts) >= 3
                and np.all((np.diff(starts) > 0.25) & (np.diff(starts) < 1.35))
                and active[:, 1 - i].mean() < 0.15
            ):
                return name
        return "unknown"


class Review:
    def __init__(self, options):
        self.options = options
        self.history = {}
        self.open = {}
        self.events = []
        self.pending = {}

    def cue(self, kind, t, index, measurement, track=None, hold=0.2):
        key = kind, track
        start, last, first = self.pending.get(key, (t, t, index))
        if t - last > 0.35:
            start, first = t, index
        self.pending[key] = start, t, first
        if t - start < hold:
            return
        old = self.open.get(key)
        if old and t - old["end"] < 1:
            old.update(end=t, last_frame=index)
        elif len(self.events) < 2000:
            item = {
                "type": kind,
                "start": start,
                "end": t,
                "track": track,
                "first_frame": first,
                "last_frame": index,
                "support": measurement,
                "confidence": "low"
                if track is not None or kind == "possible visual lane departure"
                else "uncalibrated",
                "status": "review only",
                "calibration": "supplied" if self.options.camera else "unavailable",
                "telemetry": self.sensor,
                "limitations": "Unverified retrospective cue. No intent or fault inferred.",
            }
            self.events.append(item)
            self.open[key] = item

    def update(self, image, t, index, objects, lines, sensor, depth=None):
        self.sensor = bool(sensor)
        h, w = image.shape[:2]
        camera = self.options.camera
        result = {}
        if index % 60 == 0:
            self.history = {
                k: v for k, v in self.history.items() if v[0] and t - v[0][-1][0] < 1
            }
            self.pending = {k: v for k, v in self.pending.items() if t - v[1] < 2}
        if sensor and self.options.aligned_imu:
            ax = sensor.get("ax", 0)
            if abs(ax) > self.options.acceleration_threshold:
                self.cue(
                    "braking candidate" if ax < 0 else "acceleration candidate",
                    t,
                    index,
                    {"ax_mps2": ax},
                )
            if abs(sensor.get("gz", 0)) > self.options.yaw_threshold:
                self.cue("rapid yaw", t, index, {"gz_rad_s": sensor["gz"]})
        offset = lateral_offset(lines, w, camera)
        if offset is not None:
            result["visual_offset_lane_widths"] = round(offset, 3)
            if abs(offset) > 0.45:
                self.cue(
                    "possible visual lane departure",
                    t,
                    index,
                    {"offset_lane_widths": offset},
                    hold=0.4,
                )
        for d in objects:
            if d.label in ("traffic light", "stop sign"):
                self.cue(
                    d.label + " visible",
                    t,
                    index,
                    {"model_score": d.confidence},
                    d.track,
                )
                continue
            if d.label not in (
                "person",
                "car",
                "truck",
                "bus",
                "bicycle",
                "motorcycle",
            ):
                continue
            if d.track not in self.history:
                self.history[d.track] = (deque(), deque(), Lamps())
            pixel, metric, lamps = self.history[d.track]
            x, y, r, b = d.box
            for series in (pixel, metric):
                while series and t - series[0][0] > 1:
                    series.popleft()
            pixel.append((t, (x + r) / 2, (y + b) / 2))
            d.forecast = forecast(pixel)
            if depth is not None:
                dh, dw = depth.shape
                region = depth[
                    int(y * dh / h) : math.ceil(b * dh / h),
                    int(x * dw / w) : math.ceil(r * dw / w),
                ]
                if region.size:
                    d.relative_closeness = round(float(np.median(region)), 3)
            if d.label not in ("car", "truck", "bus", "motorcycle"):
                continue
            d.light_pattern = lamps.update(image[y:b, x:r], t)
            if d.light_pattern != "unknown":
                self.cue(
                    d.light_pattern,
                    t,
                    index,
                    {"quality": "reflection and vehicle orientation unresolved"},
                    d.track,
                    0,
                )
            estimate = ground(camera, d.box, w, h)
            if not estimate:
                metric.clear()
                continue
            metric.append((t, *estimate))
            lateral, distance = estimate
            d.range_estimate = {
                "longitudinal_m": round(distance, 2),
                "lateral_m": round(lateral, 2),
                "quality": "camera input, assumed ground contact",
            }
            d.closing = closing(metric)
            if d.closing and d.closing["ttc_s"] < self.options.ttc_threshold:
                self.cue("closing path candidate", t, index, d.closing, d.track)
            if abs(lateral) < 1 and sensor and sensor.get("speed_mps", 0) > 4:
                gap = distance / sensor["speed_mps"]
                if gap < self.options.gap_threshold:
                    self.cue(
                        "short headway candidate",
                        t,
                        index,
                        {"seconds": gap},
                        d.track,
                        0.5,
                    )
        return result
