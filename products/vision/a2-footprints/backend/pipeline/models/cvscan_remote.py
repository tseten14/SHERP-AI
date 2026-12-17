"""
Engines hosted by the CV-Scan-Satellite backend (SAM 3, YOLO, YOLO-World).

What this file does:
  Implements `RemoteCVScanModel`, a thin HTTP client that POSTs an image to the
  sibling CV-Scan-Satellite service (`/detect`) and returns its JSON response.

Why it exists:
  Heavy AI weights and satellite tuning live in CV-Scan-Satellite. This project
  reuses that service instead of embedding GPU/model code here, keeping the
  review API lightweight.

Where it fits:
  Registered in `registry.py` under names `sam3`, `yolo`, and `yolo_world`.
  Called whenever someone runs a live scan or the batch `detect.py` script.

What it interacts with:
  - `config.CVSCAN_API_URL` (default http://localhost:8000)
  - Started via `scripts/dev/run_cvscan_backend.sh` / `npm run dev`

In plain English:
  When you click "Scan" on the website, this class is the messenger that carries
  the satellite photo to the AI service next door and brings building outlines
  back.
"""
from __future__ import annotations

from io import BytesIO

import httpx
import requests
from PIL import Image

import config

from .base import SegmentationModel


class RemoteCVScanModel(SegmentationModel):
    """
    Proxy to a CV-Scan-Satellite engine running on another port.

    SAM 3 tradeoffs: promptable and flexible (it is the only engine here that also
    detects *entrances*), and its overlapping-window tiling finds small rural
    structures well. But its polygons come from raster masks, so building corners
    are rounded — weaker when you need crisp vertices. Slow on CPU for large areas.

    Inputs to constructor:
      name — engine id sent as the `engine` query param (e.g. "sam3").
      supports_entrances — True only for SAM 3.
      timeout — HTTP timeout in seconds (scans can take minutes on CPU).
    """

    def __init__(self, name: str, *, supports_entrances: bool = False, timeout: int = 1800, url: str | None = None):
        self.name = name
        self.supports_entrances = supports_entrances
        # MPS tiled satellite scans (Harvard SAM3_SAT_* settings) can exceed 10 minutes.
        self.timeout = timeout
        self.url = url or config.CVSCAN_API_URL

    def detect(self, image: bytes, *, mode: str = "satellite") -> dict:
        """
        POST the image to CV-Scan `/detect` with `mode=satellite`.

        Returns: The remote JSON body (pixel polygons + image size).
        Side effects: Network call; raises if the service is down or errors.
        """
        params = {"mode": mode, "engine": self.name}
        with Image.open(BytesIO(image), formats=("JPEG", "PNG", "WEBP")) as raster:
            extension = "jpg" if raster.format == "JPEG" else raster.format.lower()
            files = {"file": (f"area.{extension}", image, Image.MIME[raster.format])}
        if config.CVSCAN_SOCKET and self.url == config.CVSCAN_API_URL:
            transport = httpx.HTTPTransport(uds=config.CVSCAN_SOCKET)
            # SAM 3.1 tracks a still image through the multiplex checkpoint and can outlast the fast SAM 3 worker budget.
            budget = self.timeout if self.name == "sam3.1" else min(90, self.timeout)
            try:
                with httpx.Client(transport=transport, timeout=httpx.Timeout(budget, connect=3)) as client:
                    response = client.post("http://localhost/detect", params=params, files=files)
                    response.raise_for_status()
                    return response.json()
            except httpx.TimeoutException as error:
                raise requests.Timeout("The local model worker took too long to answer.") from error
            except httpx.HTTPError as error:
                raise requests.RequestException(str(error)) from error
        resp = requests.post(
            f"{self.url}/detect",
            params=params,
            files=files,
            timeout=self.timeout,
        )
        resp.raise_for_status()
        return resp.json()

    def detect_entrances(self, image: bytes) -> dict:
        if not self.supports_entrances:
            return super().detect_entrances(image)
        result = self.detect(image, mode="streetview")
        result["detections"] = [row for row in result.get("detections", []) if
                                any(term in str(row.get("label", "")).lower() for term in ("door", "entrance"))]
        return result
