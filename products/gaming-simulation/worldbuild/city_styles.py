"""Resolve architectural finishes once per footprint, before any cell clipping.

Only eight individually art-directed street elevations are asserted here.
Every other undocumented finish is an inference. Parcel dates are context
for the palette, not measurements of individual structures.
"""

import hashlib
import json
import random
from collections import Counter

import numpy as np
from PIL import Image, ImageDraw
import shapely as sh

# Window types in city_walls.gdshader. 8 is the shopfront and 9 the solid pier.
BRICK, ARCH, PAIRED, STONE, SIDING, GLASS, PANEL, SHED = range(8)
PARKING, ROOF, DECO = range(10, 13)
# Art direction on the footprints in city_landmarks.py. See the reference
# register in docs/streets.md for dates, addresses and interpretation limits.
CORNERS = {
    "way/485972927": (BRICK, "546776"),
    "way/488659508": (ARCH, "bd885c"),
    "way/493526513": (STONE, "c6bdaa"),
    "way/493526521": (PAIRED, "944e39"),
    "way/467844847": (DECO, "d8c9ae"),
    "way/467844854": (STONE, "cbbea5"),
    "way/154202627": (ARCH, "b68560"),
    "way/154203600": (DECO, "e1d4ac"),
}
MASONRY = "994e39 904b3d ab5e43 814838 a7624c 904939 793e31 b97954 a78868 925841 6f4135 ae6c51 b69975 ba8459"
LIMESTONE = "bca98d d9cebb a89c8e d4b892 bdb6a8 c9b498"
TIMBER = "c1bdb1 f0e8d6 b2b6b4 788c93 e4d8c4 969980 e4ddce 55697a bca97f 7d847a 8a4535 c8bca3 efe7d8 83958f c9cacf d1bf8a"
CLADDING = "938f8a b9b1a6 d9d7d0 656c6d 97a5a8 454e53 677176 b5a392 c7c9c7"
LOW = {"house", "detached", "bungalow", "terrace", "semidetached_house"}
UTILITY = {
    "shed",
    "hut",
    "garage",
    "garages",
    "barn",
    "carport",
    "storage_tank",
    "roof",
}


def design(fid, rec, g):
    seed = int.from_bytes(hashlib.sha256(fid.encode()).digest()[:8], "little")
    rng = random.Random(seed)
    kind = rec.get("kind", "yes")
    use = rec.get("land_use", "").lower()
    year = rec.get("year", rec.get("parcel_year"))
    unknown = kind in {"yes", "residential"}
    garage = kind in UTILITY or (unknown and g.area < 55)
    home = kind in LOW or (
        unknown and (g.area < 290 or ("single family" in use and g.area < 580))
    )
    floors = rec.get("levels")
    height = rec.get("height_m")
    if garage:
        style = SHED
    elif (
        kind in {"parking", "parking_entrance"}
        or "parking structure" in rec.get("name", "").lower()
    ):
        style = PARKING
    elif home:
        style = (
            BRICK
            if rec.get("material") == "brick"
            or (year and 1935 <= year <= 1975 and rng.random() < 0.47)
            else SIDING
        )
    elif (
        kind in {"industrial", "warehouse", "hangar", "service"} or "industrial" in use
    ):
        style = PANEL
    elif kind in {"church", "cathedral", "chapel", "religious"}:
        style = ARCH
    elif rec.get("material") in ("glass", "glass_fibre"):
        style = GLASS
    elif rec.get("material") in ("stone", "limestone"):
        style = STONE
    elif year and year < 1935:
        style = rng.choice([ARCH, BRICK, PAIRED, STONE, BRICK, ARCH])
    elif (height or 0) > 23 or (floors or 0) > 6 or (year and year >= 1990):
        style = (
            rng.choice([GLASS, PAIRED, GLASS, STONE, PANEL, BRICK])
            if kind != "apartments"
            else rng.choice([PAIRED, BRICK, GLASS])
        )
    elif kind in {"school", "university", "dormitory", "apartments"}:
        style = rng.choice([BRICK, PAIRED, BRICK, STONE, PAIRED])
    else:
        style = rng.choice([ARCH, BRICK, PAIRED, BRICK, STONE, GLASS, PANEL])
    if rec.get("material") == "brick" and style not in (ARCH, PAIRED):
        style = BRICK
    palette = {
        SIDING: TIMBER,
        SHED: TIMBER,
        STONE: LIMESTONE,
        GLASS: CLADDING,
        PANEL: CLADDING,
        PARKING: LIMESTONE,
    }.get(style, MASONRY)
    tone = rec.get("color", rng.choice(palette.split())).lstrip("#")
    style, tone = CORNERS.get(fid, (style, tone))
    pitch = rec.get("roof_shape")
    pitched = (
        (home or garage)
        if pitch is None
        else pitch
        in {"gabled", "hipped", "half-hipped", "pyramidal", "gambrel", "skillion"}
    )
    if not floors:
        floors = (
            max(1, round(height / (3.1 if home else 3.7)))
            if height
            else (1 if garage or style == PANEL else 2 if home else 3)
        )
    floors = min(35, max(1, round(floors)))
    if not height:
        height = floors * (3.05 if home or garage else 4.7 if style == PANEL else 3.6)
    roof = rec.get(
        "roof_color",
        rng.choice("565452 74675e 5f6067 554840 6d685f 757476 494d52".split()),
    ).lstrip("#")
    if (
        rec.get("roof_material") in ("copper", "metal", "tiles")
        and "roof_color" not in rec
    ):
        roof = {"copper": "75a095", "metal": "878e92", "tiles": "974f37"}[
            rec["roof_material"]
        ]
    return dict(
        landmark=fid if fid in CORNERS else "",
        style=style,
        variant=(seed >> 9) % 256,
        rgb=int(tone, 16),
        roof=int(roof, 16),
        pitched=pitched,
        pitch=pitch,
        home=home,
        floors=floors,
        height=max(2.4, min(120, height)),
        shop=not (home or garage)
        and (
            kind in {"commercial", "retail", "supermarket", "shop", "hotel"}
            or (unknown and "commercial" in use and style != PANEL)
        ),
    )


def prepare(features, shapes, evidence, directory):
    targets = {
        f["id"]: design(f["id"], evidence[f["id"]], g)
        for f, g in zip(features, shapes)
        if f["kind"] == "building"
    }
    from city_identity import coverage

    report = dict(
        sources=coverage(evidence),
        shapes=dict(Counter(d["style"] for d in targets.values())),
        fingerprints=len(
            set(
                (d["style"], d["rgb"], d["variant"], d["roof"])
                for d in targets.values()
            )
        ),
        footprints=len(targets),
    )
    (directory / "architecture.json").write_text(json.dumps(report, indent=2))
    return targets


def pilot_lookup(key, x, y, candidates, directory):
    """Associations for the already sculpted blocks. Runtime never reads this map.

    Paint the real footprint over the edge tolerance so the original 12 cm
    deep window returns and adjoining party walls take their owner's finish.
    """
    raster = Image.new("I", (800, 800))
    draw = ImageDraw.Draw(raster)
    lookup = [[0, 0]]
    for tolerance in (0.45, 0):
        for i, (g, d) in enumerate(candidates, 1):
            if tolerance:
                lookup.append(
                    [d["rgb"], d["style"] * 256 + d["variant"], d["landmark"]]
                )
                g = g.buffer(tolerance, join_style="mitre")
            for poly in sh.get_parts(g):
                if poly.geom_type != "Polygon":
                    continue
                for index, ring in enumerate(sh.get_rings(poly)):
                    points = (sh.get_coordinates(ring) - [x, y]) * 5
                    draw.polygon(points.ravel().tolist(), fill=0 if index else i)
    assert len(lookup) < 256
    Image.fromarray(np.asarray(raster, dtype=np.uint8)).save(
        directory / (key + ".walls.png")
    )
    (directory / (key + ".walls.json")).write_text(json.dumps(lookup))
