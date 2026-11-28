#!/usr/bin/env bash
# Speed of the screens with a long renewal list (not part of the e2e run: it takes a minute).
# Builds the web app, starts the server in demo mode on a free port with a temporary data folder
# (PGlite, or PostgreSQL when DATABASE_URL is set in the environment; use an empty database), loads a list of PERF_POLICIES policies
# (default 2000) and measures first load, a change by the same person and a change arriving in
# another person's open page. Prints one table.
# Usage: bash test/perf/run.sh            DATABASE_URL=postgres://... bash test/perf/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"
node tools/build-web.mjs > /dev/null

PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
DATA="$(mktemp -d /tmp/hd-perf-XXXXXX)"
LOG="$DATA/server.log"
export E2E_BASE="http://localhost:$PORT"
export E2E_ADMIN_EMAIL="admin@demo.invalid"
export E2E_ADMIN_PASS="first-password-$RANDOM-x"
export E2E_SHOTS="$DATA/shots"

DEMO=true APP_ENV=development DATA_DIR="$DATA/data" PORT="$PORT" HOST=127.0.0.1 PUBLIC_URL="$E2E_BASE" LOG_LEVEL=warn \
  BOOTSTRAP_ADMIN_EMAIL="$E2E_ADMIN_EMAIL" BOOTSTRAP_ADMIN_NAME="Lalitha Sekar" BOOTSTRAP_ADMIN_PASSWORD="$E2E_ADMIN_PASS" \
  node "$ROOT/node_modules/tsx/dist/cli.mjs" "$ROOT/src/server/main.ts" > "$LOG" 2>&1 &
SERVER=$!
stop() { kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true; rm -rf "$DATA"; }
trap stop EXIT
for i in $(seq 1 120); do
  if curl -s "$E2E_BASE/readyz" 2>/dev/null | grep -q '"Database schema","ok":true'; then break; fi
  if ! kill -0 "$SERVER" 2>/dev/null; then echo "The server stopped during start-up:"; cat "$LOG"; exit 1; fi
  sleep 0.5
done
E2E_TEAM_PASS="$(grep -o 'shown only this once: [A-Za-z0-9]*' "$LOG" | tail -1 | awk '{print $NF}')"
export E2E_TEAM_PASS
python3 "$ROOT/test/perf/measure.py"
