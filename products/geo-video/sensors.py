"""Optional drive sidecars and privacy-aware observation exports."""

import base64
import json

import cv2
import numpy as np

from audit import Audit, export
from media import InvalidVideo
from telemetry import Matcher, Timeline


def png(array):
    ok, data = cv2.imencode(".png", array)
    if not ok:
        raise InvalidVideo("Map encoding failed")
    return base64.b64encode(data).decode("ascii")


class Sensors:
    def __init__(self, root, options, video):
        self.root = root
        self.options = options
        self.audit = Audit(video)
        self.route = None
        self.imu = None
        self.matcher = None

        def sidecar(name):
            return (root / name).read_text(encoding="utf-8-sig")

        try:
            if options.telemetry:
                self.route = Timeline(
                    sidecar("telemetry"),
                    options.telemetry,
                    options.offset_s,
                    options.drift_ppm,
                )
            if options.imu:
                self.imu = Timeline(
                    sidecar("imu"), "csv", options.imu_offset_s, options.drift_ppm
                )
            if options.roads:
                self.matcher = Matcher(sidecar("roads"))
        except Exception as e:
            raise InvalidVideo(
                "Check sidecar format, GPS ranges, increasing timestamps and file selection."
            ) from e

    def at(self, t):
        sample = self.route.at(t) if self.route else None
        imu = self.imu.at(t) if self.imu else None
        if imu:
            sample = {
                **(sample or {}),
                **{
                    k: v
                    for k, v in imu.items()
                    if k in ("ax", "ay", "az", "gx", "gy", "gz")
                },
                "imu_source": "csv",
                "imu_interpolated": imu["interpolated"],
            }
        match = self.matcher.match(sample) if self.matcher else None
        return sample, match

    def observe(self, obs, sample, match):
        if sample:
            public = {
                k: v
                for k, v in sample.items()
                if self.options.location
                or k not in ("lat", "lon", "accuracy_m", "source_time")
            }
            obs.measurements["telemetry"] = public
        if self.options.location and match:
            obs.measurements["match"] = match
        self.audit.observe(
            obs,
            sample if self.options.location else None,
            match if self.options.location else None,
        )

    def finish(self, events, *, last_frame_s):
        (self.root / "events.json").write_text(
            json.dumps(
                {"schema_version": "1.1", "review_candidates": events}, allow_nan=False
            )
        )
        export(
            self.root / "sites.geojson",
            self.audit,
            self.route if self.options.location else None,
            self.matcher,
            last_frame_s=last_frame_s,
        )
        return {
            "sites": len(self.audit.features),
            "gps_rejected": self.route.rejected if self.route else 0,
        }


def dense_layers(model, opts):
    data = {
        "closeness_png": png(np.rint(model.closeness * 255).astype(np.uint8)),
        "conditions": model.conditions,
    }
    if opts.surface:
        data["semantic_png"] = png(model.semantic)
    return data
