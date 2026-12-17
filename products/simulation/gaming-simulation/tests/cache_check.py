"""Compare fresh and reused Godot shader caches without clearing the player's cache."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

PRODUCT = Path(__file__).resolve().parents[1]
SUPPORT = Path.home() / "Library/Application Support"


def run(label):
    data = Path(os.environ["SHERPAI_GAME_DATA"]).resolve(strict=True)
    engine = os.getenv("SHERPAI_GODOT", data / "tools/Godot.app/Contents/MacOS/Godot")
    # macOS resolves custom user directories relative to Application Support.
    # Require a private, new directory with no previous engine state.
    root = data / "profiles" / label
    private = (root / "isolated-user").relative_to(SUPPORT)
    if any(c in str(private) for c in ('"', "\\", "\n", "\r")):
        raise ValueError("Invalid cache path")
    root.mkdir(exist_ok=False, parents=True)
    cache = SUPPORT / private / "shader_cache"
    results = {}
    revision = subprocess.check_output(
        ["git", "rev-parse", "--short", "HEAD"], cwd=PRODUCT, text=True
    ).strip()
    with tempfile.TemporaryDirectory(dir=root) as temp:
        project = Path(temp) / "native"
        shutil.copytree(
            PRODUCT / "native", project, ignore=shutil.ignore_patterns(".godot")
        )
        settings = project / "project.godot"
        settings.write_text(
            settings.read_text().replace(
                "[application]",
                f'[application]\nconfig/use_custom_user_dir=true\nconfig/custom_user_dir_name="{private}"',
                1,
            )
        )
        for phase in ("fresh", "reused"):
            output = root / phase
            output.mkdir()
            cache_bytes = sum(p.stat().st_size for p in cache.rglob("*") if p.is_file())
            with (output / "engine.log").open("w") as log:
                start = time.monotonic()
                subprocess.run(
                    [
                        "/usr/bin/sandbox-exec",
                        "-f",
                        "tests/offline.sb",
                        engine,
                        "--path",
                        project,
                        "res://free_roam/audit.tscn",
                        "--",
                        "--audit-mode=startup",
                        f"--label={label}-{phase}",
                        f"--revision={revision}",
                    ],
                    cwd=PRODUCT,
                    check=True,
                    timeout=150,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                )
            elapsed = time.monotonic() - start
            report = root.with_name(label + "-" + phase) / "scenarios.json"
            case = json.loads(report.read_text())
            if len(case["cases"]) != 1 or case["cases"][0]["scenario"] != "empty":
                raise RuntimeError("Expected only the initial driving scenario")
            if not any(path.is_file() for path in cache.rglob("*")):
                raise RuntimeError("Engine did not populate the isolated shader cache")
            results[phase] = dict(
                shader_bytes_before=cache_bytes,
                startup_ms=case["startup_ms"],
                total_process_seconds=round(elapsed, 3),
                scenario=case["cases"][0],
            )
            print(phase, cache_bytes, case["startup_ms"], round(elapsed, 3), flush=True)
    (root / "comparison.json").write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("label", help="New private profile name")
    label = parser.parse_args().label
    if not label.replace("-", "").isalnum() or len(label) > 64:
        parser.error("Use a short alphanumeric name with optional dashes")
    run(label)
