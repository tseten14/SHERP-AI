"""Georeferenced scan crops: Esri (Harvard live-scan path) and optional USGS NAIP."""
from io import BytesIO

from PIL import Image
import requests

import config


def fetch_esri_export(bbox, size):
    """One georeferenced JPEG for a WGS84 bbox (Harvard CV_Building_Footprints /api/scan)."""
    west, south, east, north = bbox
    w, h = size
    response = requests.get(
        config.ESRI_EXPORT_URL,
        params={
            "bbox": f"{west},{south},{east},{north}",
            "bboxSR": "4326",
            "imageSR": "4326",
            "size": f"{w},{h}",
            "format": "jpg",
            "f": "image",
        },
        timeout=(5, 30),
    )
    response.raise_for_status()
    if not response.headers.get("Content-Type", "").startswith("image/"):
        raise requests.HTTPError("Esri did not return a scan image.")
    return response.content


def _checked_crop(content, size):
    try:
        with Image.open(BytesIO(content)) as image:
            actual_size = image.size
            blank = all(lo == hi for lo, hi in image.convert("RGB").getextrema())
    except OSError as exc:
        raise requests.HTTPError("The imagery service returned an unreadable crop.") from exc
    if actual_size != tuple(size):
        raise requests.HTTPError("The imagery service returned an unexpected raster size.")
    if blank:
        raise requests.HTTPError("The imagery service returned a blank crop.")
    return content


def fetch_scan_image(bbox, size):
    response = requests.get(config.SCAN_IMAGERY_URL, params={
        "bbox": ",".join(map(str, bbox)),
        "bboxSR": "4326", "imageSR": "4326",
        "size": ",".join(map(str, size)),
        "format": "jpg", "f": "image",
        "adjustAspectRatio": "false", "returnSquarePixels": "false",
    }, timeout=(10, 90))
    response.raise_for_status()
    if "image/" not in response.headers.get("Content-Type", ""):
        raise requests.HTTPError("The imagery service did not return an image.")
    return _checked_crop(response.content, size)


def fetch_paint_image(bbox, size):
    """Use the configured crop service where it has imagery and World Imagery elsewhere."""
    try:
        return fetch_scan_image(bbox, size)
    except requests.RequestException:
        return _checked_crop(fetch_esri_export(bbox, size), size)
