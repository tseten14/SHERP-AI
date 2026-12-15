"""Fit clock rate and offset from paired observations, or derive pinhole values from surveyed inputs."""

import argparse
import json
import math

import numpy as np

from temporal import Camera


def clock(anchors):
    a = np.asarray(anchors, dtype=float)
    if (
        a.ndim != 2
        or a.shape[1] != 2
        or len(a) < 2
        or not np.isfinite(a).all()
        or not (np.diff(a, axis=0) > 0).all()
    ):
        raise ValueError("Supply increasing sensor and video times in seconds")
    x, y = a.T
    rate, offset = np.polyfit(x, y, 1)
    ppm = (rate - 1) * 1e6
    if abs(ppm) > 5000 or abs(offset) > 86400:
        raise ValueError("Alignment outside supported range")
    return {
        "offset_s": round(float(offset), 6),
        "drift_ppm": round(float(ppm), 3),
        "residual_max_s": float(abs(y - x * rate - offset).max()),
    }


def camera(width, height, hfov_deg, horizon_row, mount_m):
    if not (
        0 < width <= 4096
        and 0 < height <= 4096
        and 0 <= horizon_row < height
        and 1 < hfov_deg < 175
    ):
        raise ValueError("Check display geometry")
    focal = width / (2 * math.tan(math.radians(hfov_deg) / 2))
    pitch = math.degrees(math.atan((height / 2 - horizon_row) / focal))
    return Camera(focal_px=focal, height_m=mount_m, pitch_deg=pitch).model_dump()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--pair", nargs=2, type=float, action="append", metavar=("SENSOR_S", "VIDEO_S")
    )
    group.add_argument(
        "--camera",
        nargs=5,
        type=float,
        metavar=("WIDTH", "HEIGHT", "HFOV", "HORIZON_Y", "HEIGHT_M"),
    )
    args = parser.parse_args()
    print(json.dumps(clock(args.pair) if args.pair else camera(*args.camera), indent=2))
