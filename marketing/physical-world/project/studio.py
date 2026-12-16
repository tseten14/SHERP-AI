"""Project-local stdio MCP. Fixed operations only, no arbitrary paths or command strings."""

from mcp.server.mcpserver import MCPServer
from pathlib import Path
from typing import Literal
import os
import subprocess
import sys
import shutil
from threading import Lock

s = MCPServer("Physical World edit suite")
cache = Path(os.environ["CACHE"])
project = Path(__file__).resolve().parent
lock = Lock()


@s.tool()
def inventory() -> dict:
    """Inspect the offline model and capture cache without opening any private inputs."""
    hub = Path.home() / ".cache/huggingface/hub"
    return dict(
        phosphene=bool(shutil.which("phosphene")),
        assets={k: len(list((cache / "frames").glob(k + "*.jpg"))) for k in "odmge"},
        weights={
            name: sum(
                1
                for f in hub.glob("models--*" + name + "*/snapshots/*/**/*.safetensors")
                if f.is_file()
            )
            for name in ["LTX", "Wan2.2", "HunyuanVideo", "MiniMax-H3", "DA3", "FLUX"]
        },
    )


@s.tool()
def shot(number: int) -> str:
    """Read the directed prompt, movement, transition and reference for a shot."""
    rows = (project / "shots.tsv").read_text().splitlines()
    if not 0 < number < len(rows):
        raise ValueError("Shot outside the timeline")
    return rows[number]


@s.tool()
def render(
    stage: Literal[
        "field",
        "vision",
        "voice",
        "campaign-voice",
        "mix",
        "draft",
        "frames",
        "exports",
        "film",
        "verify-film",
        "board",
        "verify",
    ],
) -> str:
    """Render a selected stage from the local cache, one job at a time."""
    command = {
        "field": ["atlas.py", "field"],
        "vision": ["atlas.py", "vision"],
        "voice": ["home_voice.py"],
        "campaign-voice": ["voice.py", "am_michael"],
        "mix": ["mix.py"],
        "draft": ["edit.py", "draft"],
        "frames": ["edit.py"],
        "exports": ["export.py"],
        "film": ["export.py", "long"],
        "verify-film": ["verify.py", "Master", "Web"],
        "board": ["board.py"],
        "verify": ["verify.py"],
    }[stage]
    with lock:
        run = subprocess.run(
            [sys.executable, *command],
            cwd=project,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            timeout=2700,
        )
        if run.returncode:
            raise RuntimeError(run.stdout[-1200:])
        return run.stdout[-1200:] or "Completed"


if __name__ == "__main__":
    s.run(transport="stdio")
