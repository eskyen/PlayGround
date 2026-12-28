#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

: "${CAPTURE_URL:?Set CAPTURE_URL to the exact preview URL to capture.}"
: "${CAPTURE_DIR:?Set CAPTURE_DIR to the evidence output directory.}"
: "${RUNTIME_DIR:?RUNTIME_DIR must point to the OMGithub runtime scripts.}"

if [[ ! "$CAPTURE_URL" =~ ^https?:// ]]; then
  echo "CAPTURE_URL must be an absolute http(s) URL." >&2
  exit 1
fi
CAPTURE_RUNNER="$RUNTIME_DIR/scripts/default-capture.mjs"
if [[ ! -f "$CAPTURE_RUNNER" ]]; then
  echo "Browser capture runner is missing: $CAPTURE_RUNNER" >&2
  exit 1
fi

/usr/bin/time -p mkdir -p "$CAPTURE_DIR"
CAPTURE_READY_SELECTOR='#piano .key:first-child' CAPTURE_STRICT=1 CAPTURE_AUTO_START=false \
  /usr/bin/time -p node "$CAPTURE_RUNNER"
