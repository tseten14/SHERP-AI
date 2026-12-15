"""Offline, bounded sidecars. SI units. Never extrapolate past observations."""

import csv
import io
import itertools
import json
import math
import operator
from bisect import bisect_left
from datetime import UTC, datetime
from functools import reduce

import numpy as np
from defusedxml import ElementTree
from scipy.spatial import cKDTree

LIMITS = {
    "lat": 90,
    "lon": 180,
    "accuracy_m": 10000,
    "speed_mps": 130,
    "ax": 200,
    "ay": 200,
    "az": 200,
    "gx": 100,
    "gy": 100,
    "gz": 100,
}
R = 6371008.8


def point(lon, lat):
    lon, lat = float(lon), float(lat)
    if not (-180 <= lon <= 180 and -85 <= lat <= 85):
        raise ValueError("Invalid local-map coordinate")
    return lon, lat


def xy(origin, p):
    return (
        np.radians(
            [
                ((p[0] - origin[0] + 180) % 360 - 180)
                * math.cos(math.radians(origin[1])),
                p[1] - origin[1],
            ]
        )
        * R
    )


def lonlat(origin, offset):
    lon, lat = np.degrees(np.asarray(offset) / R)
    return [
        (origin[0] + lon / math.cos(math.radians(origin[1])) + 180) % 360 - 180,
        origin[1] + lat,
    ]


def nmea(text):
    def degrees(raw, side):
        if side not in ("E", "W", "N", "S"):
            raise ValueError("NMEA hemisphere")
        whole, minutes = divmod(float(raw), 100)
        if not 0 <= minutes < 60:
            raise ValueError("NMEA minutes")
        return (whole + minutes / 60) * (-1 if side in ("S", "W") else 1)

    for line in text.splitlines():
        if not line.startswith(("$GPRMC,", "$GNRMC,")):
            continue
        body, check = line.strip()[1:].split("*")
        if reduce(operator.xor, map(ord, body)) != int(check, 16):
            raise ValueError("NMEA checksum")
        fields = body.split(",")
        if len(fields) < 10 or fields[2] != "A":
            continue
        instant = datetime.strptime(fields[9] + fields[1][:6], "%d%m%y%H%M%S").replace(
            tzinfo=UTC
        )
        yield {
            "t": instant.timestamp() + float("0" + fields[1][6:]),
            "lat": degrees(fields[3], fields[4]),
            "lon": degrees(fields[5], fields[6]),
            "speed_mps": float(fields[7]) * 0.514444,
        }


def gpx(text):
    root = ElementTree.fromstring(text)
    for trk in root.iterfind(".//{*}trkpt"):
        raw = trk.findtext("{*}time")
        if not raw:
            continue
        dt = datetime.fromisoformat(raw)
        if not dt.tzinfo:
            raise ValueError("GPX needs a timezone")
        yield {
            "t": dt.timestamp(),
            "lat": trk.get("lat"),
            "lon": trk.get("lon"),
            "accuracy_m": trk.findtext("{*}extensions/{*}accuracy_m"),
        }


class Timeline:
    def __init__(self, text, fmt, offset=0, ppm=0):
        rows = {
            "csv": lambda s: csv.DictReader(io.StringIO(s)),
            "gpx": gpx,
            "nmea": nmea,
        }[fmt](text)
        self.samples = []
        self.times = []
        self.source = fmt
        self.rejected = 0
        base = None
        for i, row in enumerate(rows):
            if i >= 100000:
                raise ValueError("Too many sensor samples")
            instant = float(row["t"])
            if base is None:
                base = 0 if fmt == "csv" else instant
            t = (instant - base) * (1 + ppm * 1e-6) + offset
            if (
                not math.isfinite(t)
                or abs(t) > 86400
                or (self.times and t <= self.times[-1])
            ):
                raise ValueError("Sensor timestamps must increase")
            sample = {k: float(row[k]) for k in LIMITS if row.get(k) not in (None, "")}
            if (
                not sample
                or any(not abs(v) <= LIMITS[k] for k, v in sample.items())
                or any(sample.get(k, 0) < 0 for k in ("accuracy_m", "speed_mps"))
            ):
                raise ValueError("Invalid sensor value")
            if ("lat" in sample) != ("lon" in sample):
                raise ValueError("Incomplete position")
            if "lat" in sample:
                pos = point(sample["lon"], sample["lat"])
                if self.samples and "lat" in self.samples[-1]:
                    last = self.samples[-1]
                    if np.linalg.norm(xy((last["lon"], last["lat"]), pos)) > max(
                        35, 85 * (t - self.times[-1])
                    ):
                        self.rejected += 1
                        continue
            self.times.append(t)
            self.samples.append({**sample, "t": t, "source_time": instant})
        if not self.samples:
            raise ValueError("No usable telemetry")

    def at(self, t):
        i = bisect_left(self.times, t)
        if i < len(self.times) and abs(self.times[i] - t) < 1e-6:
            return {**self.samples[i], "source": self.source, "interpolated": False}
        if not 0 < i < len(self.times):
            return None
        a, b = self.samples[i - 1 : i + 1]
        span = b["t"] - a["t"]
        if span > 2:
            return None
        f = (t - a["t"]) / span
        interpolated = {}
        for k in a.keys() & b.keys() & LIMITS.keys():
            if k in ("ax", "ay", "az", "gx", "gy", "gz") and span > 0.25:
                continue
            delta = b[k] - a[k]
            if k == "lon":
                delta = (delta + 180) % 360 - 180
            interpolated[k] = a[k] + f * delta
        if not interpolated:
            return None
        if "lon" in interpolated:
            interpolated["lon"] = (interpolated["lon"] + 180) % 360 - 180
        if "accuracy_m" in interpolated:
            interpolated["accuracy_m"] = max(a["accuracy_m"], b["accuracy_m"])
        return {
            **interpolated,
            "t": t,
            "source": self.source,
            "interpolated": True,
            "bracket": [a["t"], b["t"]],
            "source_time": a["source_time"] + f * (b["source_time"] - a["source_time"]),
        }


class Matcher:
    """Online probabilistic projection onto a user-supplied local centerline graph."""

    def __init__(self, text):
        data = json.loads(text)
        if data["type"] != "FeatureCollection":
            raise ValueError("Expected a FeatureCollection")
        self.origin = None
        self.segments = []
        self.last = None
        mid = []
        for idx, feature in enumerate(data["features"]):
            geo = feature["geometry"]
            if geo["type"] != "LineString":
                raise ValueError("Expected road LineStrings")
            key = str(feature.get("id", idx))[:80]
            points = [point(*p) for p in geo["coordinates"]]
            for u, v in itertools.pairwise(points):
                if self.origin is None:
                    self.origin = u
                a, b = xy(self.origin, u), xy(self.origin, v)
                length = np.linalg.norm(b - a)
                if length < 0.1:
                    continue
                if max(np.linalg.norm(a), np.linalg.norm(b)) > 50000:
                    raise ValueError("Use a local graph within 50 km")
                count = math.ceil(length / 25)
                if len(mid) + count > 100000:
                    raise ValueError("Graph too large")
                step = (b - a) / count
                for j in range(count):
                    start = a + step * j
                    self.segments.append((key, start, step))
                    mid.append(start + step * 0.5)
        if not mid:
            raise ValueError("Empty road graph")
        self.index = cKDTree(mid)

    def match(self, sample):
        if not sample or "lon" not in sample:
            return None
        p = xy(self.origin, (sample["lon"], sample["lat"]))
        sigma = max(4, sample.get("accuracy_m", 12))
        if sigma > 50:
            return None
        nearby = {}
        for i in self.index.query_ball_point(p, 65):
            key, a, step = self.segments[i]
            q = a + step * np.clip(np.dot(p - a, step) / np.dot(step, step), 0, 1)
            dist = float(np.linalg.norm(p - q))
            if dist > min(50, 3 * sigma):
                continue
            cost = 0.5 * (dist / sigma) ** 2
            if self.last and 0 < sample["t"] - self.last[0] <= 2:
                _, old, raw, projected = self.last
                cost += abs(
                    np.linalg.norm(q - projected) - np.linalg.norm(p - raw)
                ) / sigma + 0.35 * (key != old)
            if key not in nearby or cost < nearby[key][0]:
                nearby[key] = (float(cost), q, dist)
        if not nearby:
            return None
        key = min(nearby, key=lambda k: nearby[k][0])
        cost, q, dist = nearby[key]
        share = 1 / sum(math.exp(cost - v[0]) for v in nearby.values())
        self.last = (sample["t"], key, p, q)
        return {
            "segment": key,
            "projection": lonlat(self.origin, q),
            "residual_m": dist,
            "relative_weight": share,
            "ambiguous": share < 0.75 or dist > sigma or "accuracy_m" not in sample,
        }
