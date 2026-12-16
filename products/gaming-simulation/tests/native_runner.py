#!/usr/bin/python3
"""Test-only child process. The launcher passes exactly its normal arguments."""

import os
import resource
import subprocess
import sys
import time
from pathlib import Path

root = Path(os.environ["SHERPAI_GAME_DATA"])
mode = (root / "scenario").read_text()
if mode not in ("qa", "hold", "smoke", "web"):
    raise ValueError("Unexpected test scenario")
args = sys.argv[1:]
# The web journey uses the real player path, including saved preferences.
# Redirect Godot and macOS home-directory lookups into this disposable run.
env = dict(os.environ, HOME=str(root), CFFIXED_USER_HOME=str(root))
if mode == "web":
    if "--disable-render-loop" not in args or any(
        arg.startswith("--journey-") for arg in args
    ):
        raise ValueError("Expected an interactive, offscreen Free Roam session")
    env["SHERPAI_WEB_QA"] = "1"
    route = (root / ".web-munger").is_file()
    if route or (root / ".web-fps").is_file():
        env["SHERPAI_WEB_FPS"] = "1"
    if route:
        project = Path(args[args.index("--path") + 1])
        scene = args.index("res://free_roam/game.tscn")
        args[scene : scene + 1] = [
            "--script",
            str(project.parent / "tests/web_munger.gd"),
        ]
else:
    if "--" not in args:
        args.append("--")
    args.append("--journey-" + mode)
with (root / "events").open("a") as log:
    with subprocess.Popen(
        [str(root / "godot"), "--audio-driver", "Dummy", *args],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    ) as child:
        print("INSTANCE", child.pid, file=log, flush=True)
        for line in child.stdout:
            print(line, file=log, end="", flush=True)
            if line.startswith("SHERPAI_GAME "):
                print(line, end="", flush=True)
                if '"playable"' in line:
                    print("PLAYABLE", time.time_ns() // 1000000, file=log, flush=True)
    print("PEAK_RSS", resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss, file=log)
    sys.exit(child.returncode)
