"""Minimal newline-delimited JSON-RPC client for the stdio production server."""

import json
import subprocess
import sys
from pathlib import Path

p = subprocess.Popen(
    [sys.executable, str(Path(__file__).with_name("studio.py"))],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    text=True,
)


def send(method, params, i=None):
    m = {"jsonrpc": "2.0", "method": method, "params": params}
    if i is not None:
        m["id"] = i
    print(json.dumps(m), file=p.stdin, flush=True)
    if i is not None:
        for raw in p.stdout:
            r = json.loads(raw)
            if r.get("id") == i:
                if "error" in r or r["result"].get("isError"):
                    raise RuntimeError(r)
                print(r["result"].get("content", r["result"]), flush=True)
                return
        raise RuntimeError("MCP disconnected")


try:
    send(
        "initialize",
        {
            "protocolVersion": "2025-11-25",
            "capabilities": {},
            "clientInfo": {"name": "film-queue", "version": "1.0"},
        },
        1,
    )
    send("notifications/initialized", {})
    for i, arg in enumerate(sys.argv[1:], 2):
        key, params = (
            ("inventory", {})
            if arg == "inventory"
            else ("shot", {"number": int(arg)})
            if arg.isdigit()
            else ("render", {"stage": arg})
        )
        send("tools/call", {"name": key, "arguments": params}, i)
finally:
    p.stdin.close()
    p.wait()
