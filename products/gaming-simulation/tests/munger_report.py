"""Summarise an offline Munger test directory, keeping frame traces private."""

import argparse
import csv
import json
import math
import os
import re
import statistics
import subprocess
import tempfile
from pathlib import Path


def stats(values):
    ordered = sorted(values)
    if not ordered or not all(math.isfinite(v) for v in ordered):
        raise ValueError("Missing or invalid timing data")
    return {
        "median": round(statistics.median(ordered), 3),
        "p95": round(ordered[math.ceil(0.95 * len(ordered)) - 1], 3),
        "p99": round(ordered[math.ceil(0.99 * len(ordered)) - 1], 3),
        "max": round(ordered[-1], 3),
    }


def pacing(intervals):
    """Keep the strict frame budget separate from a one-second FPS counter."""
    if not intervals or any(not math.isfinite(ms) or ms <= 0 for ms in intervals):
        raise ValueError("Expected positive frame times")
    # Count frames in (start, start+1s] for every complete sliding window.
    # A minimum can only occur when a frame leaves through the left edge.
    times = [0]
    for ms in intervals:
        times.append(times[-1] + round(ms * 1_000_000))
    end = 0
    minimum = None
    for index, start in enumerate(times):
        limit = start + 1_000_000_000
        if limit > times[-1]:
            break
        while end + 1 < len(times) and times[end + 1] <= limit:
            end += 1
        count = end - index
        minimum = count if minimum is None else min(minimum, count)
    tail = sorted(intervals, reverse=True)[: math.ceil(len(intervals) / 100)]
    return {
        "minimum_frames_in_one_second": minimum,
        "slowest_1pct_ms": round(statistics.mean(tail), 3),
        "low_1pct_fps": round(1000 / statistics.mean(tail), 2),
        "over_16_67ms": sum(i > 1000 / 60 for i in intervals),
        "over_33_33ms": sum(i > 1000 / 30 for i in intervals),
        "wall_ms": stats(intervals),
    }


def frame_stats(rows):
    intervals = [float(r["wall_ms"]) for r in rows]
    gpu = [float(r["gpu_ms"]) for r in rows if float(r["gpu_ms"]) > 0]
    return {
        "frames": len(rows),
        "average_fps": round(1000 / statistics.mean(intervals), 2),
        **pacing(intervals),
        "gpu_ms": stats(gpu),
        "cpu_render_ms": stats(float(r["cpu_ms"]) for r in rows),
    }


def web_stats(path):
    data = json.loads(path.read_text())
    route = data["route"]
    if not (
        route["done"]
        and not route["failed"]
        and route["turns"] == 6
        and route["finish_gap_m"] < 1.5
        and route["physicsHz"] == 60
        and route["renderer"] == "metal"
        and len(data["intervals"]) == data["frames"] - 1
        and route["visitedCells"] > route["peakCells"]
    ):
        raise ValueError("Incomplete in-page drive")
    return {
        "frames": data["frames"],
        "average_fps": round(data["averageFps"], 2),
        **pacing(data["intervals"]),
    }


def summarize(folder):
    log = (folder / "run.log").read_text()
    if "ERROR:" in log:
        raise ValueError("Engine errors in run.log")
    views = folder / "views.csv"
    if views.exists():
        with views.open() as handle:
            data = list(csv.DictReader(handle))
        result = {}
        for view in ("approach", "thompson", "entrance"):
            group = [r for r in data if r["view"] == view]
            if len(group) != 150 or not (folder / f"{view}.png").is_file():
                raise ValueError(f"Incomplete view {view}")
            result[view] = frame_stats(group)
        return result
    route = json.loads((folder / "route.json").read_text())
    with (folder / "frames.csv").open() as handle:
        rows = list(csv.DictReader(handle))
    if not (
        route["done"]
        and not route["failed"]
        and route["turns"] == 6
        and route["finish_gap_m"] < 1.5
        and route["physics_hz"] == 60
        and route["driver"] == "metal"
        and (not route.get("windowed") or route.get("hidden_updates") == 0)
        and len(rows) == route["frames"]
        and route["visited_cells"] > route["peak_cells"]
    ):
        raise ValueError(f"Incomplete Metal route {route}")
    result = dict(route, **frame_stats(rows))
    for name in ("calls", "tri"):
        for category in ("visible", "shadow"):
            key = f"{category}_{name}"
            result[key] = stats(int(row[key]) for row in rows)
        result["combined_" + name] = stats(
            int(r["visible_" + name]) + int(r["shadow_" + name]) for r in rows
        )
    # A real-window sample observes a completed engine draw. The cost of
    # reading its counter isn't a draw duration.
    for key in ("worst_attach_us", "scale"):
        result[key] = stats(float(row[key]) for row in rows)
    if not route.get("windowed"):
        result["draw_ms"] = stats(float(row["draw_ms"]) for row in rows)
    for key in ("static", "video", "texture", "buffer"):
        result[key + "_peak_mib"] = round(
            max(int(r[key + "_bytes"]) for r in rows) / 2**20, 2
        )
    rss = re.search(r"(\d+)\s+maximum resident set size", log)
    result["rss_peak_mib"] = round(int(rss[1]) / 2**20, 2) if rss else None
    return result


def benchmark(mode, cap, original):
    product = Path(__file__).resolve().parents[1]
    home = Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"
    profile = Path(
        os.getenv("SHERPAI_GAME_DATA", home / "profiles/downloaded")
    ).resolve()
    engine = Path(
        os.getenv("SHERPAI_GODOT", profile / "tools/Godot.app/Contents/MacOS/Godot")
    )
    if not engine.is_file() or not (profile / "ann-arbor/free-roam.json").is_file():
        raise SystemExit(
            "Install the Free Roam pack or set SHERPAI_GAME_DATA and SHERPAI_GODOT"
        )
    parent = home / "profiles/munger"
    parent.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix=mode + "-", dir=parent))
    print("Saving private measurements to", folder, flush=True)
    command = [
        "/usr/bin/time",
        "-l",
        "/usr/bin/sandbox-exec",
        "-f",
        "tests/offline.sb",
        str(engine),
        "--audio-driver",
        "Dummy",
        *([] if mode == "window" else ["--disable-render-loop"]),
        "--path",
        "native",
        "--script",
        str(product / "tests/munger_benchmark.gd"),
        "--",
        str(folder),
        cap,
    ]
    if mode == "views":
        command.append("--views")
    if mode in ("window", "retina"):
        command.append("--" + mode)
    if original:
        command.append("--original-munger")
    with (folder / "run.log").open("w") as output:
        subprocess.run(
            command,
            cwd=product,
            stdout=output,
            stderr=subprocess.STDOUT,
            check=True,
            env=dict(os.environ, SHERPAI_GAME_DATA=str(profile)),
            timeout=500,
        )
    return folder


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folders", type=Path, nargs="*", help="Summarize existing runs")
    parser.add_argument(
        "--run",
        choices=("drive", "window", "retina", "views"),
        help="Run a new muted Metal test",
    )
    parser.add_argument("--cap", choices=("live", "60"), default="live")
    parser.add_argument("--original-munger", action="store_true")
    parser.add_argument("--web", type=Path, help="Play here munger-fps.json")
    parser.add_argument(
        "--require-60", action="store_true", help="Fail on any interval over 1/60 s"
    )
    options = parser.parse_args()
    if options.run:
        options.folders.append(
            benchmark(options.run, options.cap, options.original_munger)
        )
    if not options.folders and not options.web:
        parser.error("Provide an existing folder or --run")
    results = []
    for directory in options.folders:
        data = summarize(directory)
        report = json.dumps(data, indent=2)
        (directory / "summary.json").write_text(report + "\n")
        print(directory, report)
        if "frames" in data:
            results.append(data)
    if options.web:
        data = web_stats(options.web)
        print(options.web, json.dumps(data, indent=2))
        results.append(data)
    if options.require_60:
        if not results:
            parser.error("--require-60 needs at least one complete drive")
        if any(item["over_16_67ms"] for item in results):
            raise SystemExit("60 fps frame budget exceeded")
