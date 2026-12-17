#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

python=.venv/bin/python
installed=.venv/sherpai-runtime-requirements.txt
if [[ ! -x "$python" ]] || ! cmp -s requirements.txt "$installed"; then
  if ! command -v uv >/dev/null; then
    echo "[Geo-Video] Install uv to prepare the local player. See products/vision/geo-video/README.md." >&2
    exit 1
  fi
  echo "[Geo-Video] Preparing the local Python environment. The first run may download dependencies."
  if [[ ! -x "$python" ]]; then
    uv venv --python 3.11 --allow-existing .venv
  fi
  uv pip install --python "$python" -r requirements.txt
  cp requirements.txt "$installed"
fi

# The installer checks hashes and only downloads missing weights.
"$python" weights.py
exec "$python" -m uvicorn api:app --host 127.0.0.1 --port 8186 --no-access-log
