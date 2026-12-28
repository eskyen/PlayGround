#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"
PORT="${PORT:-3000}"
export PORT

run() { /usr/bin/time -p "$@"; }

STATIC_DIR="$PROJECT_DIR/dist"
if [[ -f "$PROJECT_DIR/package.json" ]]; then
  if [[ -f "$PROJECT_DIR/package-lock.json" ]]; then
    run npm ci
  else
    run npm install
  fi
  if node -e "process.exit(require('./package.json').scripts?.build ? 0 : 1)"; then
    run npm run build
  else
    run mkdir -p "$STATIC_DIR"
    run cp "$PROJECT_DIR/index.html" "$PROJECT_DIR/app.js" "$STATIC_DIR/"
  fi
else
  run mkdir -p "$STATIC_DIR"
  run cp "$PROJECT_DIR/index.html" "$PROJECT_DIR/app.js" "$STATIC_DIR/"
  if [[ -d "$PROJECT_DIR/assets" ]]; then
    run cp -R "$PROJECT_DIR/assets" "$STATIC_DIR/"
  fi
fi

if [[ ! -f "$STATIC_DIR/index.html" ]]; then
  echo "Static build output is missing index.html: $STATIC_DIR" >&2
  exit 1
fi
if [[ ! -f "$PROJECT_DIR/server.mjs" ]]; then
  echo "Required application server is missing: $PROJECT_DIR/server.mjs" >&2
  exit 1
fi

WEB_META_DIR="${OPENCODE_WEB_DIR:-/home/runner/work/_temp/omgithub-web}"
DEPLOYMENT_OUTPUT="$WEB_META_DIR/deployment-output.json"
run mkdir -p "$WEB_META_DIR"
PROJECT_DIR="$PROJECT_DIR" STATIC_DIR="$STATIC_DIR" DEPLOYMENT_OUTPUT="$DEPLOYMENT_OUTPUT" run node --input-type=module -e 'import { writeFileSync } from "node:fs"; writeFileSync(process.env.DEPLOYMENT_OUTPUT, JSON.stringify({ project: process.env.PROJECT_DIR, directory: process.env.STATIC_DIR }) + "\n");'

cd "$STATIC_DIR"
exec /usr/bin/time -p node "$PROJECT_DIR/server.mjs"
