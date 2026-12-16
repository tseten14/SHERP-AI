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
if mode not in ("qa", "hold", "smoke"):
    raise ValueError("Unexpected test scenario")
args = sys.argv[1:]
if "--" not in args:
    args.append("--")
with (root / "events").open("a") as log:
    with subprocess.Popen(
        [str(root / "godot"), *args, "--journey-" + mode],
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
