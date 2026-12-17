#!/usr/bin/env bash
# Run duplicate dedup + Claude building triage (same flow as Harvard CV project).
set -euo pipefail

. "$(dirname "$0")/../lib/load_env.sh"

if [ -z "${ANTHROPIC_API_KEY:-}" ]; then
  echo "run_ai_qa: ANTHROPIC_API_KEY is empty — add it to the repo-root .env first." >&2
  exit 1
fi

cd "$REPO_DIR/backend/pipeline"

echo "=== Step 1/2: duplicate cleanup (geometric merge + Claude pair check) ==="
"$REPO_DIR/.venv/bin/python" dedup_confirmed.py

echo ""
echo "=== Step 2/2: building triage (Claude second opinion on every confirmed) ==="
"$REPO_DIR/.venv/bin/python" ai_triage.py "$@"

echo ""
echo "Done. Dismiss flags in the app or via /api/ai-review/* after reviewing suggestions."