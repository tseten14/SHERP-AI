"""Run with /usr/bin/sandbox-exec -f tests/offline.sb python3 tests/offline.py."""
import errno
import json
import os
import signal
import socket
import sys
import subprocess
import tempfile
import time
from pathlib import Path
from urllib import request, error

roam_test = "--roam" in sys.argv
city_test = "--city" in sys.argv
runtime_args = "--roam-qa --quiet-window" if roam_test else "--world-qa" if city_test else "--acceptance"
if city_test and "--native-size" in sys.argv:
    runtime_args += " --native-size"
root = Path(__file__).resolve().parents[1]
data = Path(os.environ.get("SHERPAI_GAME_DATA", Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"))
engine = Path(os.environ.get("SHERPAI_GODOT", data / "tools/Godot.app/Contents/MacOS/Godot"))
with socket.socket() as probe:
    probe.settimeout(1)
    assert probe.connect_ex(("192.0.2.1", 443)) in (errno.EPERM, errno.EACCES), "External network denial is required"
with tempfile.TemporaryDirectory() as scratch:
    from shlex import quote
    scratch = Path(scratch)
    output = scratch / "result.log"
    wrapper = scratch / "test-runtime"
    wrapper.write_text("#!/bin/sh\nexec " + quote(str(engine)) + ' --audio-driver Dummy "$@" -- ' + runtime_args + ' >' + quote(str(output)) + " 2>&1\n")
    wrapper.chmod(0o700)
    # Pick an available loopback port for a real SherpAI game-only session.
    with socket.socket() as listener:
        listener.bind(("127.0.0.1",0))
        port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    with subprocess.Popen(["node","scripts/dev-server.mjs","--game-only","--port",str(port)],cwd=root.parents[1],env={**os.environ,"SHERPAI_GODOT":str(wrapper)},stdout=subprocess.PIPE,text=True,start_new_session=True) as server:
        try:
            assert origin in server.stdout.readline()
            assert b"Gaming Simulation" in request.urlopen(origin).read()
            url = origin + "/local-games/gaming-simulation"
            page = request.urlopen(url).read()
            assert b"Launch Gaming Simulation" in page
            if roam_test:
                assert b"Drive Ann Arbor" in page
                url += "/free-roam"
            if city_test:
                assert b"Explore Ann Arbor" in page
                url += "/ann-arbor"
            try:
                request.urlopen(request.Request(url,data=b"",headers={"Origin":"http://example.invalid"}))
                raise AssertionError("Foreign origin accepted")
            except error.HTTPError as rejected:
                assert rejected.code == 403
            status = request.Request(url, headers={"Accept": "application/json"})
            prepared = json.load(request.urlopen(status))
            assert prepared["available"] and prepared["running"] is None
            launch = request.Request(url,data=b"",headers={"Origin":origin, "Accept": "application/json"})
            assert request.urlopen(launch).status == 202
            with request.urlopen(launch) as duplicate:
                assert duplicate.status == 200
                assert json.load(duplicate)["running"] == ("roam" if roam_test else "city" if city_test else "track")
            assert json.load(request.urlopen(status))["running"] == ("roam" if roam_test else "city" if city_test else "track")
            form = request.Request(url, data=b"", headers={"Origin": origin})
            assert b"already open" in request.urlopen(form).read()
            deadline = time.monotonic()+(180 if roam_test or city_test else 45)
            while time.monotonic() < deadline:
                lines = output.read_text().splitlines() if output.exists() else []
                matches = [line.removeprefix("OFFLINE_PASS ") for line in lines if line.startswith("OFFLINE_PASS ")]
                if city_test:
                    reports = [json.loads(line.removeprefix("WORLD_QA ")) for line in lines if line.startswith("WORLD_QA ")]
                    if reports:
                        result = reports[0]
                        assert result["views"] == result["contacts"] == 10
                        assert result["viewport"] == ([1440, 810] if "--native-size" in sys.argv else [800, 450])
                        assert result["peak_chunks"] < result["distinct_chunks"]
                        assert not any("ERROR:" in line for line in lines)
                        print(json.dumps(result,indent=2))
                        break
                if roam_test:
                    reports = [json.loads(line[8:]) for line in lines if line.startswith("ROAM_QA ")]
                    if reports:
                        result = reports[0]
                        assert not any("ERROR:" in line for line in lines), lines[-30:]
                        assert result["distance_m"] > 100 and result["max_mps"] > 5, result
                        assert len(result["physical_cells"]) > 1 and result["wheel_contact_ticks"] > 1200, result
                        assert result["traffic_edges"] > 0 and result["animation_ticks"] > 0, result
                        assert result["pedestrian_arrivals"] > 0 and result["audio_tracks"] == 7, result
                        assert result["images"] == 12 and result["resident_peak"] < 35, result
                        print(json.dumps(result, indent=2))
                        break
                if matches:
                    result = json.loads(matches[0])
                    assert result["render_driver"] == "metal" and result["audio"]
                    print(json.dumps(result,indent=2))
                    break
                if any("ERROR:" in line for line in lines):
                    raise RuntimeError("\n".join(lines))
                state=json.load(request.urlopen(status))
                if state["running"] is None and not any(line.startswith(("ROAM_QA ", "WORLD_QA ", "OFFLINE_PASS ")) for line in lines):
                    raise RuntimeError(f"Native process exited before its report: {state}, {lines[-6:]}")
                time.sleep(0.2)
            else:
                raise TimeoutError(output.read_text() if output.exists() else "No launch log")
            deadline = time.monotonic()+12
            while json.load(request.urlopen(status))["running"] is not None:
                if time.monotonic() > deadline:
                    raise TimeoutError("Native game did not close after its acceptance run")
                time.sleep(.1)
            final_log = output.read_text()
            assert "ERROR:" not in final_log, final_log[-3000:]
            if roam_test:
                (data/"ann-arbor/free-roam-qa/offline.log").write_text(final_log)
        finally:
            try:
                os.killpg(server.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
