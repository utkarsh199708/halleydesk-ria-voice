#!/usr/bin/env bash
# End-to-end tests of the screens against the real server in demo mode.
# Builds the web app, starts the server on a free port with a temporary data directory,
# waits for /readyz, runs every t*.py script in order, and stops the server.
# Usage: bash test/e2e/run.sh [t03_rules.py ...]   (default: every script)
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"
E2E="$ROOT/test/e2e"

node tools/build-web.mjs

PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
DATA="$(mktemp -d /tmp/hd-e2e-XXXXXX)"
LOG="$DATA/server.log"
export E2E_BASE="http://localhost:$PORT"
export E2E_ADMIN_EMAIL="admin@demo.invalid"
export E2E_ADMIN_PASS="first-password-$RANDOM-x"
export E2E_SHOTS="${E2E_SHOTS:-$E2E/shots}"
mkdir -p "$E2E_SHOTS"

DEMO=true APP_ENV=development DATA_DIR="$DATA/data" PORT="$PORT" HOST=127.0.0.1 PUBLIC_URL="$E2E_BASE" LOG_LEVEL=info \
  BOOTSTRAP_ADMIN_EMAIL="$E2E_ADMIN_EMAIL" BOOTSTRAP_ADMIN_NAME="Lalitha Sekar" BOOTSTRAP_ADMIN_PASSWORD="$E2E_ADMIN_PASS" \
  node "$ROOT/node_modules/tsx/dist/cli.mjs" "$ROOT/src/server/main.ts" > "$LOG" 2>&1 &
SERVER=$!
stop() { kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true; rm -rf "$DATA"; }
trap stop EXIT

for i in $(seq 1 120); do
  if curl -fs "$E2E_BASE/readyz" > /dev/null 2>&1 || curl -s "$E2E_BASE/readyz" 2>/dev/null | grep -q '"Database schema","ok":true'; then break; fi
  if ! kill -0 "$SERVER" 2>/dev/null; then wait "$SERVER" && CODE=0 || CODE=$?; echo "The server stopped during start-up (exit $CODE):"; cat "$LOG"; exit 1; fi
  sleep 0.5
done
# the demo team's password is printed once in the start-up log
E2E_TEAM_PASS="$(grep -o 'shown only this once: [A-Za-z0-9]*' "$LOG" | tail -1 | awk '{print $NF}')"
if [ -z "$E2E_TEAM_PASS" ]; then echo "No demo team password in the server log:"; cat "$LOG"; exit 1; fi
export E2E_TEAM_PASS

SCRIPTS=("$@")
if [ ${#SCRIPTS[@]} -eq 0 ]; then SCRIPTS=($(cd "$E2E" && ls t*.py | sort)); fi
FAILED=0
for s in "${SCRIPTS[@]}"; do
  echo "== $s"
  if ! python3 "$E2E/$s"; then FAILED=$((FAILED+1)); fi
done
if [ "$FAILED" -ne 0 ]; then
  echo "$FAILED of ${#SCRIPTS[@]} scripts failed. Server log: last 40 lines"; grep -v -e "incoming request" -e "request completed" "$LOG" | tail -40 | cut -c1-400
  exit 1
fi
echo "All ${#SCRIPTS[@]} scripts passed."
