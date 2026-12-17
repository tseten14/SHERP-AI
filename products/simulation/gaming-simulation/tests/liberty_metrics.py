"""Summarize the private replay's wall-clock and submitted viewport timings."""

import argparse
import csv
import json
from pathlib import Path
import re


def percentiles(values):
    if not values:
        return None
    values.sort()
    return [round(values[int(p * len(values))], 3) for p in (0.5, 0.95, 0.99)]


def summary(folder):
    log = (folder / "perf.log").read_text()
    viewport = re.search(r"MEASURE \(([\d.]+), ([\d.]+)\) mode (\d+)", log)
    end = re.search(r"END ([\d.]+)", log)
    if not viewport or not end or "ERROR:" in log:
        raise ValueError(f"Incomplete or invalid measurement in {folder}")
    with (folder / "render.csv").open() as file:
        rows = [row for row in csv.DictReader(file) if float(row["seconds"]) >= 3]
    if not rows:
        raise ValueError("No samples after the 3 s warmup")

    def series(name):
        return [float(r[name]) for r in rows]

    def rendered(row):
        # force_draw(false) submits a non-presenting frame without advancing
        # Engine.get_frames_drawn() on the tested Godot 4.8 macOS build.
        return int(row["draws"]) + int(row.get("offscreen", 0))

    def measured(name):
        return [float(r[name]) for r in rows if rendered(r) and float(r[name]) > 0]

    times = series("ms")
    seconds = sum(times) / 1000
    size = [int(float(x)) for x in viewport.group(1, 2)]
    scales = sorted(set(series("scale")))
    peak = re.search(r"(\d+)\s+maximum resident set size", log)
    footprint = re.search(r"(\d+)\s+peak memory footprint", log)
    loaded = re.search(r"LOGICAL_CELL_BYTES (\d+)", log)
    forced = re.search(r"offscreen (\d+)", log)
    # Accumulate ticks without a draw into the next draw interval. Dropped
    # ticks otherwise make the slowest frames look better than they were.
    intervals = []
    pending = 0.0
    for row in rows:
        pending += float(row["ms"])
        if rendered(row):
            intervals.append(pending)
            pending = 0.0
    if not intervals:
        raise ValueError("No rendered frames")
    return dict(
        viewport=size,
        mode=int(viewport[3]),
        ready_ms=int(re.search(r"ready_ms (\d+)", log)[1]),
        scales=[round(f, 2) for f in scales],
        internal_pixels=[[round(d * f) for d in size] for f in (scales[0], scales[-1])],
        distance_m=round(float(end[1]), 2),
        ticks=len(rows),
        frames=int(sum(series("draws"))),
        offscreen_including_warmup=int(forced[1]) if forced else None,
        manual_draws=sum(int(row.get("offscreen", 0)) for row in rows)
        if "offscreen" in rows[0]
        else None,
        seconds=round(seconds, 3),
        updates_per_second=round(len(rows) / seconds, 3),
        draws_per_second=round(sum(series("draws")) / seconds, 3),
        tick_ms=percentiles(times),
        frame_ms=percentiles(intervals),
        gpu_ms=percentiles(measured("gpu")),
        cpu_ms=percentiles(measured("cpu")),
        max_ms=round(max(intervals), 3),
        over_33=sum(v > 1000 / 30 for v in intervals),
        cells=int(max(series("cells"))),
        visited=int(max(series("visited"))),
        rss_mb=round(int(peak[1]) / 1e6, 2) if peak else None,
        footprint_mb=round(int(footprint[1]) / 1e6, 2) if footprint else None,
        cell_mb=round(int(loaded[1]) / 1e6, 2) if loaded else None,
        static_mb=round(max(series("static_mb")), 2),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folders", type=Path, nargs="+")
    for folder in parser.parse_args().folders:
        print(folder.name, json.dumps(summary(folder)))
