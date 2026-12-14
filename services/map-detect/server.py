"""Loopback image detector and two-view location estimator for the MAP verification panel."""

import hmac
import io
import json
import math
import os
from collections import OrderedDict
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler

import torch
from PIL import Image
from torchvision.models.detection import (
    ssdlite320_mobilenet_v3_large,
    SSDLite320_MobileNet_V3_Large_Weights,
)

CLASSES = {
    "stop sign": ("traffic", "stop"),
    "traffic light": ("traffic", "traffic_signals"),
    "fire hydrant": ("furniture", "fire_hydrant"),
    "bench": ("furniture", "bench"),
}
weights = SSDLite320_MobileNet_V3_Large_Weights.DEFAULT
history = OrderedDict()


@lru_cache(maxsize=1)
def model():
    return ssdlite320_mobilenet_v3_large(weights=weights).eval()


@torch.inference_mode()
def detect(image):
    pred = model()([weights.transforms()(image)])[0]
    width, height = image.size
    boxes = []
    for label, score, box in zip(
        pred["labels"].tolist(), pred["scores"].tolist(), pred["boxes"].tolist()
    ):
        category = CLASSES.get(weights.meta["categories"][label])
        if category and score >= 0.55:
            normalized = [
                max(0, min(1, v / d))
                for v, d in zip(box, [width, height, width, height])
            ]
            boxes.append(
                {
                    "class": category[0],
                    "subclass": category[1],
                    "confidence": score,
                    "box": normalized,
                }
            )
    return boxes


def triangulate(origin, bearing, previous, previous_bearing):
    # Intersect horizontal rays in a local east/north tangent plane. Reject weak baselines and parallax.
    metres_x = 111195 * math.cos(math.radians(origin[1]))
    dx, dy = (previous[0] - origin[0]) * metres_x, (previous[1] - origin[1]) * 111195
    if not 4 <= math.hypot(dx, dy) <= 45:
        return
    a, b = math.radians(bearing), math.radians(previous_bearing)
    det = math.sin(a - b)
    if abs(det) < 0.10:
        return
    r = (dx * math.cos(b) - dy * math.sin(b)) / det
    s = (dx * math.cos(a) - dy * math.sin(a)) / det
    if 1 < r < 60 and 1 < s < 60:
        return [
            origin[0] + math.sin(a) * r / metres_x,
            origin[1] + math.cos(a) * r / 111195,
        ]


def check(frame, image):
    boxes = detect(image)
    camera = frame.get("cameraParameters") or []
    sequence = frame.get("sequence")
    # Without camera calibration, return image boxes and leave map coverage empty.
    if (
        frame.get("cameraType") != "perspective"
        or not camera
        or not sequence
        or camera[0] <= 0
    ):
        return {"detections": boxes, "coverage": []}
    width, height = image.size
    focal = camera[0] * max(width, height)
    fov = math.degrees(2 * math.atan(width / (2 * focal)))
    previous = history.get(sequence)
    bearings = []
    for box in boxes:
        x0, _, x1, _ = box["box"]
        angle = frame["heading"] + math.degrees(
            math.atan((((x0 + x1) / 2) - 0.5) * width / focal)
        )
        bearings.append((box["subclass"], angle))
        if previous and previous["id"] != frame["imageId"]:
            candidates = [
                at
                for kind, old in previous["bearings"]
                if kind == box["subclass"]
                and (at := triangulate(frame["at"], angle, previous["at"], old))
            ]
            if (
                len(candidates) == 1
                and sum(b["subclass"] == box["subclass"] for b in boxes) == 1
            ):
                box["at"] = candidates[0]
    if not previous or frame["imageId"] != previous["id"]:
        history[sequence] = {
            "id": frame["imageId"],
            "at": frame["at"],
            "bearings": bearings,
        }
        history.move_to_end(sequence)
        if len(history) > 64:
            history.popitem(last=False)
    return {
        "detections": boxes,
        "coverage": [v[1] for v in CLASSES.values()],
        "horizontalFov": fov,
    }


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        token = os.environ.get("MAP_DETECT_TOKEN")
        if self.path != "/api/detect":
            return self.send_error(404)
        if token and not hmac.compare_digest(
            self.headers.get("Authorization", ""), "Bearer " + token
        ):
            return self.send_error(403)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 16000:
                return self.send_error(413)
            frame = json.loads(self.rfile.read(length))
            url = urlsplit(frame["imageUrl"])
            if url.scheme != "https" or not (url.hostname or "").endswith(
                (".fbcdn.net", ".fbsbx.com")
            ):
                return self.send_error(400)
            with build_opener(NoRedirect()).open(
                frame["imageUrl"], timeout=10
            ) as reply:
                data = reply.read(8_000_001)
            if len(data) > 8_000_000:
                return self.send_error(413)
            with Image.open(io.BytesIO(data)) as image:
                if image.width * image.height > 5_000_000:
                    return self.send_error(413)
                result = check(frame, image.convert("RGB"))
            body = json.dumps(result).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (ValueError, KeyError, TypeError):
            self.send_error(400)
        except Exception:
            self.send_error(502)


if __name__ == "__main__":
    model()
    HTTPServer(
        ("127.0.0.1", int(os.environ.get("MAP_DETECT_PORT", "8047"))), Handler
    ).serve_forever()
