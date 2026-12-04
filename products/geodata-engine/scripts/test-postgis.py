"""Start an isolated Unix-socket PostgreSQL cluster and run GeoData tests."""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PRODUCT = ROOT / "products/geodata-engine"
BACKEND = PRODUCT / "backend"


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
