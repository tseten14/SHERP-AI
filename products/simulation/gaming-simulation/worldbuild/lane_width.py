"""Shared metric lane cross-section for paint, arrow positions and driving paths."""

import re


def count(value, fallback):
    try:
        return min(12, max(1, int(value)))
    except (ValueError, TypeError):
        return fallback


def section(tags):
    two_way = (
        tags.get("oneway") not in ("yes", "1", "true", "-1")
        and tags.get("junction") != "roundabout"
    )
    lanes = count(tags.get("lanes"), 2 if two_way else 1)
    forward = count(
        tags.get("lanes:forward"),
        max(1, lanes - count(tags.get("lanes:backward"), (lanes + 1) // 2)),
    )
    forward = min(lanes - 1, forward) if lanes > 1 and two_way else lanes
    backward = max(1, lanes - forward) if two_way else lanes
    raw = re.fullmatch(r"(\d+(?:\.\d+)?)\s*m?", str(tags.get("width")))
    width = (
        float(raw[1])
        if raw
        else (4.2 if tags.get("highway") == "service" else 3.15 * lanes)
    )
    return lanes, forward, backward, max(0.5, min(28.0, width)), two_way


def right_offset(width, total, directed, ordinal):
    return width / 2 - (directed - ordinal - 0.5) * width / total
