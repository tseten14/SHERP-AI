"""Build the Ann Arbor archived observation subset with --fetch, or verify the checked-in files offline."""
import argparse
import hashlib
import json
import math
import subprocess
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

FRONT = Path(__file__).resolve().parents[1] / "frontend"
RAW = FRONT / "public" / "observations" / "mod11a2"
OUT = FRONT / "src" / "data" / "ann-arbor-mod11a2.json"
API = "https://modis.ornl.gov/rst/api/v1/MOD11A2"
BANDS = ("LST_Day_1km", "QC_Day")
DATES = ("A2024185", "A2024193", "A2024201")


def source(band):
    return API + "/subset?" + urlencode(dict(latitude=42.28, longitude=-83.74, band=band,
        startDate=DATES[0], endDate=DATES[-1], kmAboveBelow=4, kmLeftRight=4))


def require(ok, message):
    if not ok:
        raise ValueError(message)


def build(payloads, fetched_at):
    grid = None
    scenes = {}
    sources = []
    for band, raw in payloads.items():
        data = json.loads(raw)
        require(data["band"] == band and data["latitude"] == 42.28 and data["longitude"] == -83.74,
                "Unexpected subset or query center")
        current = {k: float(data[k]) for k in ("xllcorner", "yllcorner", "cellsize")}
        current.update({k: data[k] for k in ("nrows", "ncols")})
        require(current["nrows"] == current["ncols"] == 9 and all(math.isfinite(x) for x in current.values())
                and abs(current["cellsize"] - 926.625433) < 0.001, "Invalid MODIS native grid")
        require(grid is None or grid == current, "Thermal and QA grids differ")
        grid = current
        if band == BANDS[0]:
            require(data["units"] == "Kelvin" and float(data["scale"]) == 0.02, "Invalid temperature metadata")
        require([s["modis_date"] for s in data["subset"]] == list(DATES), "Incomplete or unordered composites")
        for scene in data["subset"]:
            code = scene["modis_date"]
            start = datetime.strptime(code, "A%Y%j").date()
            require(date.fromisoformat(scene["calendar_date"]) == start and scene["band"] == band,
                    "Date or band mismatch")
            require(scene["tile"] == "h11v04", "Unexpected tile")
            processed = datetime.strptime(scene["proc_date"], "%Y%j%H%M%S")
            meta = dict(start=str(start), end=str(start + timedelta(days=7)), tile=scene["tile"],
                        processedAt=processed.isoformat() + "Z")
            result = scenes.setdefault(code, meta.copy())
            require(all(result[k] == v for k, v in meta.items()), "Unmatched LST and QC granules")
            values = scene["data"]
            require(len(values) == 81 and all(type(v) is int for v in values), "Invalid raster length or type")
            if band == BANDS[0]:
                require(all(v == 0 or 7500 <= v <= 65535 for v in values), "Invalid temperature digital number")
            else:
                require(all(0 <= v <= 255 for v in values), "Invalid QA byte")
            result[band] = values
        sources.append(dict(band=band, url=source(band), file=f"{band}.json", sha256=hashlib.sha256(raw).hexdigest()))
    # Check that the selected coordinate falls within the central native-grid pixel.
    radius = 6371007.181
    latitude = math.radians(42.28)
    x = radius * math.radians(-83.74) * math.cos(latitude)
    y = radius * latitude
    require(int((x - grid["xllcorner"]) / grid["cellsize"]) == 4 and
            int((y - grid["yllcorner"]) / grid["cellsize"]) == 4, "Incorrect query location for native grid")
    return dict(product="MOD11A2", source="NASA Terra MODIS via ORNL DAAC", retrievedAt=fetched_at,
                documentation="https://ladsweb.modaps.eosdis.nasa.gov/missions-and-measurements/products/MOD11A2/",
                bandMetadata=API + "/bands", grid=dict(**grid, crs="MODIS Sinusoidal", sphereRadius=radius),
                sources=sources, composites=[scenes[code] for code in DATES])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Replace the snapshot from the ORNL DAAC service")
    fetch = parser.parse_args().fetch
    if fetch:
        raw = {b: subprocess.check_output(["curl", "--fail", "--silent", "--show-error", "--location",
            "--retry", "2", "--max-time", "45", source(b)]) for b in BANDS}
        stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    else:
        raw = {b: (RAW / f"{b}.json").read_bytes() for b in BANDS}
        stamp = json.loads(OUT.read_text())["retrievedAt"]
    snapshot = build(raw, stamp)
    if fetch:
        for b, body in raw.items():
            (RAW / f"{b}.json").write_bytes(body)
        OUT.write_text(json.dumps(snapshot, separators=(",", ":")) + "\n")
    else:
        require(snapshot == json.loads(OUT.read_text()), "Snapshot contents or source checksums changed")
    print(f"{len(DATES)} aligned composites, {snapshot['grid']['nrows']} × {snapshot['grid']['ncols']} cells, both source hashes verified.")


if __name__ == "__main__":
    main()
