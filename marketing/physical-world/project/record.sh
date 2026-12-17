#!/usr/bin/env bash
# Run from the project directory with the isolated loopback server already listening.
set -euo pipefail
: "${CACHE:?Set CACHE to an absolute path for the new take}"
: "${ROOT:?Set ROOT to the prepared app checkout}"
: "${GEOVIDEO:?Set GEOVIDEO to the preview products/vision/geo-video directory}"
export SOURCE="${SOURCE:-$ROOT}"
export HF_HUB_OFFLINE=1
mkdir -p "$CACHE/frames" "$CACHE/geo"
for file in earth.jpg michigan.json local-password; do
  test -s "$CACHE/$file" || { echo "Missing input $file" >&2; exit 1; }
done
node orbit.cjs
node capture.cjs map
node capture.cjs drive
TURN=19 node capture.cjs drive
node capture.cjs estate
"$SOURCE/data-pipeline/.venv-da3/bin/python" analysis.py depth
"$SOURCE/products/vision/cv-scan-satellite/backend/venv/bin/python" analysis.py cv
"$SOURCE/products/climate/thermalpredict-ai/.venv/bin/python" analysis.py heat
export SPARK_LOCAL_IP=127.0.0.1
export PYTHONPATH="$ROOT/products/mapping/geodata-engine/backend:$ROOT/packages/mapping-contracts/python"
"$SOURCE/products/mapping/geodata-engine/.venv/bin/python" analysis.py bridges
ffmpeg -loglevel error -y -framerate 24 -start_number 1872 -i "$CACHE/frames/d%d.jpg" \
  -frames:v 192 -pix_fmt yuv420p -c:v libx264 -crf 15 -f mp4 "$CACHE/geo/source"
python geov.py
python produce.py field vision
