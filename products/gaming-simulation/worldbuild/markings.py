"""Generate continuous, lane-aligned paint before cutting roads into geographic cells."""

from collections import defaultdict
import math

from shapely import STRtree, line_merge, get_parts
from shapely.geometry import Point, MultiLineString, shape
from shapely.ops import substring, unary_union

from lane_width import section


def surface(tags):
    return (
        tags.get("bridge", "no") == "no"
        and tags.get("tunnel", "no") == "no"
        and tags.get("indoor") != "yes"
        and tags.get("layer", "0") == "0"
    )


def exclusion_zones(features, network):
    tags = {f["id"]: f["tags"] for f in features}
    arms = defaultdict(dict)
    for edge in network["edges"]:
        t = tags[edge["source"]]
        if edge["mode"] != "motor" or not surface(t):
            continue
        if t["highway"] == "service" and t.get("service") != "alley":
            continue
        a, b = edge["a"], edge["b"]
        width = section(t)[3]
        arms[a][b] = arms[b][a] = width
    for node, widths in arms.items():
        if len(widths) >= 3:
            yield Point(network["nodes"][node]).buffer(max(widths.values()) / 2 + 2.35)
    for f in features:
        t = f["tags"]
        if t.get("footway") == "crossing" and surface(t):
            yield shape(f["geometry"]).buffer(1.86)


def dividers(features, network):
    """Join compatible OSM ways. Keep the same phase through intersections and tile cuts."""
    zones = list(exclusion_zones(features, network))
    tree = STRtree(zones)
    groups = defaultdict(list)
    for f in features:
        t = f["tags"]
        if f["kind"] != "road" or not surface(t) or t.get("lane_markings") == "no":
            continue
        if t["highway"] not in {
            "primary",
            "secondary",
            "tertiary",
            "residential",
            "unclassified",
        }:
            continue
        line = shape(f["geometry"])
        lanes, forward, _, width, two_way = section(t)
        if lanes < 2 or line.geom_type != "LineString" or line.length < 0.01:
            continue
        major = t["highway"] in {"primary", "secondary", "tertiary"}
        shared_turn = two_way and lanes == 3 and t.get("lanes:both_ways") == "1"
        groups[(lanes, forward, width, two_way, major, shared_turn)].append(line)

    for (lanes, forward, width, two_way, major, shared_turn), lines in groups.items():
        for path in get_parts(line_merge(MultiLineString(lines), directed=True)):
            nearby = tree.query(path.buffer(width / 2), predicate="intersects")
            mask = unary_union([zones[k] for k in sorted(nearby)])
            for n in range(1, lanes):
                lateral = width * (n / lanes - 0.5)
                if shared_turn:
                    # A shared turn pocket has a solid yellow stripe on each
                    # outer side and broken yellow lines toward its centre.
                    gap = math.copysign(0.115, lateral)
                    solid = path.offset_curve(lateral + gap)
                    yield (
                        "paint",
                        solid.buffer(0.055, cap_style="flat").difference(mask),
                    )
                    lateral -= gap
                elif two_way and n == forward:
                    if major:
                        for gap in (-0.115, 0.115):
                            stripe = path.offset_curve(lateral + gap)
                            yield (
                                "paint",
                                stripe.buffer(0.055, cap_style="flat").difference(mask),
                            )
                    continue
                for line in get_parts(path.offset_curve(lateral)):
                    for i in range(math.ceil(line.length / 9)):
                        segment = substring(line, i * 9, min(i * 9 + 3, line.length))
                        if segment.length > 0.15:
                            yield (
                                "paint" if shared_turn else "lane_dash",
                                segment.buffer(0.06, cap_style="flat").difference(mask),
                            )


def stop_span(tags, direct):
    total, forward, backward, width, _ = section(tags)
    count = forward if direct == "forward" else backward
    inset = min(0.18, 0.12 * width / total)
    return width / 2 - count * width / total + inset, width / 2 - inset
