"""Run after npm run build, under the same offline policy as tests/offline.py."""

import argparse
import errno
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request
from contextlib import contextmanager

PRODUCT = Path(__file__).resolve().parents[1]
ROOT = PRODUCT.parents[1]
DATA = Path(
    os.getenv(
        "SHERPAI_GAME_DATA",
        Path.home() / "Library/Application Support/SherpAI/Gaming Simulation",
    )
)


def port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return str(listener.getsockname()[1])


@contextmanager
def service(cwd, env, args, url):
    with subprocess.Popen(
        ["node", *args], cwd=cwd, env=env, start_new_session=True
    ) as process:
        try:
            for _ in range(80):
                if process.poll() is not None:
                    raise RuntimeError("Local test server stopped")
                try:
                    with urllib.request.urlopen(url, timeout=2) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.25)
            else:
                raise RuntimeError("Local test server unavailable")
            yield
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=6)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)


def run(scratch, web_only=False, web_fps=False, web_munger=False):
    with socket.socket() as probe:
        probe.settimeout(1)
        assert probe.connect_ex(("192.0.2.1", 443)) in (
            errno.EPERM,
            errno.EACCES,
        ), "Run with tests/offline.sb"
    data = DATA
    if web_fps or web_munger:
        web_only = True
        if "SHERPAI_GAME_DATA" not in os.environ:
            data = DATA / "profiles/downloaded"
            if not (data / ".installed").is_file():
                raise RuntimeError(
                    "Install Ann Arbor or set SHERPAI_GAME_DATA to a Liberty profile"
                )
        (scratch / (".web-munger" if web_munger else ".web-fps")).touch()
        (scratch / ".liberty").touch()
        if (data / "prototypes").is_dir():
            (scratch / "prototypes").symlink_to(
                data / "prototypes", target_is_directory=True
            )
    city = data / "ann-arbor"
    target = scratch / "ann-arbor"
    target.mkdir()
    catalog = json.loads((city / "free-roam.json").read_text())
    assert catalog.get(
        "sha256"
    ), "Rebake the versioned Free Roam catalog before testing"
    assert Path(catalog["directory"]).name == catalog["directory"] and catalog[
        "directory"
    ].startswith("roam-")
    for name in (
        "world.json",
        "free-roam.json",
        "network.json",
        "furniture.json",
        "views.json",
    ):
        shutil.copyfile(city / name, target / name)
    for name in ("native", catalog["directory"]):
        (target / name).symlink_to(city / name, target_is_directory=True)
    engine = Path(
        os.getenv("SHERPAI_GODOT", data / "tools/Godot.app/Contents/MacOS/Godot")
    )
    (scratch / "godot").symlink_to(engine)
    wrapper = scratch / "journey"
    shutil.copyfile(PRODUCT / "tests/native_runner.py", wrapper)
    wrapper.chmod(0o700)
    web, game = port(), port()
    url = "http://127.0.0.1:" + web
    run_id = secrets.token_hex(16)
    (scratch / ".qa-run").write_text(run_id)
    env = dict(
        os.environ,
        SHERPAI_NATIVE_QA=run_id,
        SHERPAI_GAME_PORT=game,
        SHERPAI_GAME_DATA=str(scratch),
        SHERPAI_GODOT=str(wrapper),
        SHERPAI_GATE_USER="qa_native",
        SHERPAI_GATE_PASSWORD=secrets.token_urlsafe(32),
        SHERPAI_GATE_SECRET=secrets.token_urlsafe(40),
        SHERPAI_PUBLIC_ORIGIN=url,
        SHERPAI_ACCOUNTS_DATABASE_URL="",
        SHERPAI_ACCOUNTS_DB=str(scratch / "qa.sqlite"),
        NEXT_TELEMETRY_DISABLED="1",
    )
    captures = os.getenv("SHERPAI_WEB_CAPTURES")
    if captures:
        folder = Path(captures).expanduser().resolve()
        if folder == ROOT or ROOT in folder.parents:
            raise ValueError(
                "Keep captures in the private game data directory outside Git"
            )
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        env["SHERPAI_WEB_CAPTURES"] = tempfile.mkdtemp(prefix="web-", dir=folder)
        print("Private web captures", env["SHERPAI_WEB_CAPTURES"], flush=True)
    with (
        service(
            ROOT,
            dict(env, HOME=str(scratch)),
            ["scripts/dev-server.mjs", "--game-only", "--port", game],
            "http://127.0.0.1:" + game,
        ),
        service(
            ROOT / "apps/web",
            env,
            [
                "../../node_modules/next/dist/bin/next",
                "start",
                "-H",
                "127.0.0.1",
                "-p",
                web,
            ],
            url + "/login",
        ),
    ):
        subprocess.run(
            [
                "node_modules/.bin/playwright",
                "test",
                "--config",
                "playwright.native.config.mjs",
                "--output",
                str(scratch / "results"),
                *(["--grep", "Play here"] if web_only else []),
            ],
            cwd=PRODUCT,
            env=env,
            check=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--web-only", action="store_true", help="Run just the in-page drive"
    )
    measurements = parser.add_mutually_exclusive_group()
    measurements.add_argument(
        "--web-fps",
        action="store_true",
        help="Measure 12 stationary seconds at Liberty before the in-page drive (implies --web-only)",
    )
    measurements.add_argument(
        "--web-munger",
        action="store_true",
        help="Measure the complete Munger to Hadley drive in Play here (implies --web-only)",
    )
    options = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="sherpai-qa-") as directory:
        run(Path(directory), options.web_only, options.web_fps, options.web_munger)
