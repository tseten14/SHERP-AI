"""Start an isolated Unix-socket PostgreSQL cluster and run GeoData tests."""

import os
import secrets
import socket
import time
import urllib.request
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PRODUCT = ROOT / "products/mapping/geodata-engine"
BACKEND = PRODUCT / "backend"


def web_checks(env, local):
    """Run real signed gateway requests against this cluster only."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    env.update(
        SHERPAI_GEODATA_DATABASE_URL=env["SHERPAI_GEODATA_TEST_DATABASE_URL"],
        SHERPAI_MAPPING_TOKEN=secrets.token_hex(32),
        SHERPAI_GEODATA_URL=url,
        SHERPAI_ACCOUNTS_DB=str(local / "accounts.sqlite"),
        SHERPAI_GATE_USER="geo_operator",
        SHERPAI_GATE_PASSWORD=secrets.token_hex(16),
        SHERPAI_GATE_SECRET=secrets.token_hex(32),
        SHERPAI_GEODATA_E2E="1",
    )
    with subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "geodata_engine.api:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        cwd=ROOT,
        env=env,
    ) as server:
        try:
            req = urllib.request.Request(
                url + "/api/geodata/v1/health",
                headers={"Authorization": "Bearer " + env["SHERPAI_MAPPING_TOKEN"]},
            )
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("GeoData failed to start")
                try:
                    with urllib.request.urlopen(req, timeout=2):
                        break
                except OSError:
                    time.sleep(0.5)
            else:
                raise RuntimeError("GeoData readiness timed out")
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                env["SHERPAI_GEODATA_WEB_PORT"] = str(sock.getsockname()[1])
            return subprocess.run(
                [
                    "npm",
                    "run",
                    "test:e2e",
                    "--",
                    "--config=playwright.geodata.config.ts",
                    "tests/mapping/mapping-gateway.spec.ts",
                    "tests/mapping/geodata-review.spec.ts",
                    "--workers=1",
                ],
                cwd=ROOT,
                env=env,
            ).returncode
        finally:
            server.terminate()


def main():
    pg_bin = os.environ.get("PG_BIN")
    if pg_bin is None:
        for path in (
            Path("/opt/homebrew/opt/postgresql@17/bin"),
            Path("/usr/local/opt/postgresql@17/bin"),
        ):
            if (path / "pg_ctl").is_file():
                pg_bin = str(path)
                break

    def tool(command, *args, **kwargs):
        executable = str(Path(pg_bin) / command) if pg_bin else command
        return subprocess.run([executable, *args], check=True, **kwargs)

    with tempfile.TemporaryDirectory(prefix="sherp-gd-", dir="/tmp") as directory:
        local = Path(directory)
        cluster = local / "data"
        owner = "geodata_test"
        role = "geodata_runtime"
        port = "55493"  # Unix socket suffix only.
        tool(
            "initdb",
            "-D",
            str(cluster),
            "-U",
            owner,
            "--no-locale",
            "--encoding=UTF8",
            "--auth-local=trust",
            "--auth-host=reject",
            stdout=subprocess.DEVNULL,
        )
        tool(
            "pg_ctl",
            "-D",
            str(cluster),
            "-l",
            str(local / "postgres.log"),
            "-w",
            "start",
            "-o",
            f"-c listen_addresses='' -k {local} -p {port}",
            stdout=subprocess.DEVNULL,
        )
        try:
            client = (
                "-X",
                "-q",
                "-h",
                directory,
                "-p",
                port,
                "-U",
                owner,
                "-d",
                "postgres",
                "-v",
                "ON_ERROR_STOP=1",
            )
            tool(
                "psql",
                *client,
                "--single-transaction",
                "-c",
                f"CREATE ROLE {role} LOGIN",
                "-f",
                str(BACKEND / "schema.sql"),
                "-v",
                f"runtime_role={role}",
                "-f",
                str(BACKEND / "runtime-role.sql"),
            )
            env = {
                **os.environ,
                "SHERPAI_GEODATA_TEST_DATABASE_URL": f"dbname=postgres user={role} host={directory} port={port}",
                "PYTHONPATH": os.pathsep.join(
                    [
                        str(ROOT / "packages/mapping-contracts/python"),
                        str(BACKEND),
                        str(PRODUCT / "scripts"),
                        os.environ.get("PYTHONPATH", ""),
                    ]
                ),
            }
            if sys.argv[1:] == ["--web"]:
                return web_checks(env, local)
            completed = subprocess.run(
                [sys.executable, "-m", "pytest", str(BACKEND / "tests"), *sys.argv[1:]],
                cwd=ROOT,
                env=env,
            )
            return completed.returncode
        finally:
            tool(
                "pg_ctl",
                "-D",
                str(cluster),
                "-w",
                "-m",
                "fast",
                "stop",
                stdout=subprocess.DEVNULL,
            )


if __name__ == "__main__":
    sys.exit(main())
