"""Sample registered public-domain imagery and LiDAR at OSM roof interiors.

The optional municipal comparison uses a separately supplied local GeoJSON;
no city geometry or municipal attributes enter the distributable asset.
"""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from shapely import STRtree, contains_xy, make_valid
from shapely.geometry import shape
from shapely.ops import unary_union

ORTHO = [-83.767, 42.26, -83.721, 42.294]
METRIC = 82488 * 111087  # square metres per square degree near 42.28 N


def footprints(path):
    pieces, props = defaultdict(list), {}
    with path.open() as stream:
        for line in stream:
            feature = json.loads(line)
            p = feature["properties"]
            tags = p.get("tags", {})
            if isinstance(tags, str):
                tags = json.loads(tags)
            if tags.get("building:part", "no") != "no" or p.get("outline_only"):
                continue
            key = p["id"]
            if not key.startswith("osm/"):
                continue
            geom = shape(feature["geometry"])
            if not geom.is_empty and geom.geom_type in ("Polygon", "MultiPolygon"):
                pieces[key].append(geom if geom.is_valid else make_valid(geom))
                props[key] = p
    for key in sorted(pieces):
        poly = unary_union(pieces[key])
        if poly.geom_type == "Polygon" and poly.area * METRIC > 12:
            yield key, poly, props[key]


def window(poly, bounds, size, margin):
    w, s, e, n = bounds
    width, height = size
    dx, dy = (e - w) / width, (n - s) / height
    left, bottom, right, top = poly.bounds
    a, b = (
        int(np.floor((left - w) / dx)) - margin,
        int(np.ceil((right - w) / dx)) + margin,
    )
    c, d = (
        int(np.floor((n - top) / dy)) - margin,
        int(np.ceil((n - bottom) / dy)) + margin,
    )
    if a < 0 or b > width or c < 0 or d > height:
        return None
    xx, yy = np.meshgrid(
        w + (np.arange(a, b) + 0.5) * dx, n - (np.arange(c, d) + 0.5) * dy
    )
    return np.s_[c:d, a:b], contains_xy(poly, xx, yy)


def roof_colour(poly, photo, bounds):
    mask = window(poly, bounds, photo.shape[1::-1], 1)
    if mask is None:
        return None
    region, inside = mask
    inside = ndimage.binary_erosion(inside)
    rgb = photo[region][inside].astype(np.float32)
    if len(rgb) < 12:
        return None
    red, green, blue = rgb.T
    sky_or_shadow = (rgb.sum(axis=1) < 138) | (rgb.min(axis=1) > 245)
    leafy = (green > red * 1.06) & (green > blue * 1.06) & (green - red > 8)
    kept = rgb[~(sky_or_shadow | leafy)]
    if len(kept) < max(12, 0.6 * len(rgb)):
        return None
    color = np.rint(np.median(kept, axis=0)).astype(int)
    return ["".join(f"{v:02x}" for v in color), len(kept)]


def relative_height(poly, surface, elevation, gaps, ground_distance, bounds):
    mask = window(poly, bounds, surface.shape[1::-1], 5)
    if mask is None:
        return None
    region, mask = mask
    inside = ndimage.binary_erosion(mask, iterations=2)
    good = inside & (gaps[region] < 1.42)
    edge = (
        ndimage.binary_dilation(mask, iterations=3)
        & ~mask
        & (ground_distance[region] < 3)
    )
    if good.sum() < max(30, 0.9 * inside.sum()) or edge.sum() < 15:
        return None
    terrain = elevation[region][edge]
    if np.ptp(np.percentile(terrain, [10, 90])) > 1.8:
        return None
    relative = surface[region] - np.median(terrain)
    # Hold out alternating four-cell patches so agreement is spatial, not
    # just the coincidence of adjacent returns in one local patch.
    y, x = np.indices(mask.shape)
    fold = (x // 4 + y // 4) % 2 == 0
    halves = [relative[good & k] for k in (fold, ~fold)]
    if min(map(len, halves)) < 12:
        return None
    peaks = [np.percentile(h, 90) for h in halves]
    q15, top = np.percentile(relative[good], [15, 90])
    if q15 < 2.7 or not 3.2 < top < 100 or max(peaks) - min(peaks) > 1.6:
        return None
    if top - q15 > max(4.0, top * 0.38):
        return None
    return [
        round(float(top), 1),
        int(good.sum()),
        round(float(abs(peaks[1] - peaks[0])), 2),
    ]


def distribution(values):
    if not len(values):
        return {}
    return dict(
        zip(
            ["p10", "median", "p90"],
            np.round(np.percentile(values, [10, 50, 90]), 3).tolist(),
        )
    )


def municipal_audit(records, path):
    data = json.loads(path.read_text())["features"]
    polygons = [shape(f["geometry"]) for f in data]
    tree = STRtree(polygons)
    matches = defaultdict(list)
    for key, poly, p, derived in records:
        candidates = []
        for index in tree.query(poly):
            candidate = polygons[index]
            if not candidate.is_valid:
                candidate = make_valid(candidate)
            overlap = candidate.intersection(poly).area
            iou = overlap / (candidate.area + poly.area - overlap)
            if iou > 0.05:
                candidates.append((iou, index))
        candidates.sort(reverse=True)
        if (
            candidates
            and candidates[0][0] >= 0.75
            and (len(candidates) == 1 or candidates[0][0] - candidates[1][0] >= 0.20)
        ):
            iou, index = candidates[0]
            matches[index].append((key, iou, p, derived))
    ious, before, after, signed_before, signed_after = [], [], [], [], []
    for index, tied in matches.items():
        if len(tied) != 1:
            continue
        key, iou, p, derived = tied[0]
        ious.append(iou)
        feet = data[index]["properties"].get("ABG_BLD_HG")
        if derived is not None and isinstance(feet, (float, int)) and feet > 2:
            municipal_mean = feet * 0.3048
            a, b = p["height_m"] - municipal_mean, derived[0] - municipal_mean
            before.append(abs(a))
            after.append(abs(b))
            signed_before.append(a)
            signed_after.append(b)
    return {
        "sourceFeatures": len(data),
        "testedOsmFootprints": len(records),
        "uniqueMatches": len(ious),
        "footprintIoU": distribution(ious),
        "heightComparisons": len(before),
        "absoluteDifferenceFromCityMeanMetres": {
            "before": distribution(before),
            "after": distribution(after),
        },
        "signedDifferenceFromCityMeanMetres": {
            "before": distribution(signed_before),
            "after": distribution(signed_after),
        },
    }


def run(args):
    public = args.public
    high_photo = np.array(Image.open(public / "capture/naip.webp").convert("RGB"))
    high_bounds = json.loads((public / "capture/manifest.json").read_text())["bounds"]
    city_photo = np.array(
        Image.open(public / "ann-arbor-naip-2022.webp").convert("RGB")
    )
    survey = np.load(args.surface)
    inputs = [
        survey[k] for k in ("surface", "ground", "gaps", "ground_distance", "bounds")
    ]
    out, counts, validation, gaps = {}, Counter(), [], []
    for key, poly, prop in footprints(args.footprints):
        color = roof_colour(poly, high_photo, high_bounds) or roof_colour(
            poly, city_photo, ORTHO
        )
        measured = (
            relative_height(poly, *inputs)
            if prop.get("height_basis") == "Estimated from footprint area" and color
            else None
        )
        if measured and measured[0] > max(15, prop["height_m"] * 2.8):
            measured = None
        validation.append((key, poly, prop, measured))
        if not color:
            continue
        counts["sampledColours"] += 1
        if measured:
            counts["relativeHeights"] += 1
            gaps.append(measured[2])
        out[key] = [
            *(round(v * 1e5) for v in poly.bounds),
            round(poly.area * METRIC, 1),
            *color,
            *(measured[:2] if measured else []),
        ]
    args.output.write_text(
        json.dumps(out, separators=(",", ":"), sort_keys=True) + "\n"
    )
    report = {
        "evidenceRows": len(out),
        **counts,
        "holdoutP90HeightDifferenceMetres": distribution(gaps),
        "inputsSha256": {
            p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in [
                args.footprints,
                args.surface,
                public / "ann-arbor-naip-2022.webp",
                public / "capture/naip.webp",
            ]
        },
    }
    if args.city:
        report["cityComparison"] = municipal_audit(validation, args.city)
        report["inputsSha256"][args.city.name] = hashlib.sha256(
            args.city.read_bytes()
        ).hexdigest()
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("footprints", "surface", "public", "output", "report"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--city", type=Path)
    run(parser.parse_args())
