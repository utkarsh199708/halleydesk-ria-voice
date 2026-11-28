#!/usr/bin/env bash
# Restore a backup made by backup.sh.
#
#   ./restore.sh --drill backups/db-2026-11-22_020000.dump
#       Restore into a scratch database, check the Activity log chain, delete the scratch
#       database. The live database and the app are not touched. This is the restore drill.
#
#   ./restore.sh backups/db-2026-11-22_020000.dump [backups/data-2026-11-22_020000.tar.gz]
#       Replace the live database (and the data directory, when a data file is given).
#       Stops the app, restores, checks the Activity log chain, starts the app.
#       Asks you to type RESTORE first; --yes skips the question.
#
# Settings (environment): COMPOSE (default "docker compose").
set -euo pipefail

cd "$(dirname "$0")"
COMPOSE=${COMPOSE:-docker compose}

drill=false; yes=false; files=()
for a in "$@"; do
  case "$a" in
    --drill) drill=true ;;
    --yes) yes=true ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    -*) echo "Unknown option $a" >&2; exit 1 ;;
    *) files+=("$a") ;;
  esac
done
if [ "${#files[@]}" -lt 1 ] || [ "${#files[@]}" -gt 2 ]; then
  echo "Give the database backup file, and optionally the data backup file. See: $0 --help" >&2; exit 1
fi
db_file=${files[0]}
data_file=${files[1]:-}
[ -f "$db_file" ] || { echo "No such file: $db_file" >&2; exit 1; }
if [ -n "$data_file" ] && [ ! -f "$data_file" ]; then echo "No such file: $data_file" >&2; exit 1; fi
if $drill && [ -n "$data_file" ]; then echo "--drill restores the database only; leave out the data file." >&2; exit 1; fi

# Check the Activity log chain of a database. $1 is the database name.
verify_chain() {
  # the app container already knows the database address; swap the database name
  $COMPOSE run --rm --no-deps -T app sh -c \
    "DATABASE_URL=\"\${DATABASE_URL%/*}/$1\" node dist-admin/tools/admin.js verify-audit"
}

$COMPOSE up -d db
echo "Waiting for the database..."
for _ in $(seq 1 30); do
  if $COMPOSE exec -T db pg_isready -U renewals -d renewals > /dev/null 2>&1; then break; fi
  sleep 2
done

if $drill; then
  scratch=renewals_drill
  trap '$COMPOSE exec -T db psql -U renewals -d postgres -qc "DROP DATABASE IF EXISTS $scratch" > /dev/null 2>&1 || true' EXIT
  $COMPOSE exec -T db psql -U renewals -d postgres -qc "DROP DATABASE IF EXISTS $scratch"
  $COMPOSE exec -T db psql -U renewals -d postgres -qc "CREATE DATABASE $scratch"
  echo "Restoring $db_file into the scratch database $scratch..."
  $COMPOSE exec -T db pg_restore -U renewals -d "$scratch" --no-owner --exit-on-error < "$db_file"
  echo "Checking the Activity log chain of the restored copy..."
  verify_chain "$scratch"
  echo "Drill passed: the backup restores and its Activity log is intact. The scratch database was removed."
  exit 0
fi

if ! $yes; then
  echo "This REPLACES the live database${data_file:+ and the data directory} with the backup."
  echo "Everything recorded since the backup was made is lost. Make a fresh backup first if unsure."
  read -r -p "Type RESTORE to continue: " answer
  [ "$answer" = "RESTORE" ] || { echo "Cancelled; nothing was changed."; exit 1; }
fi

echo "Stopping the app (calls in progress are allowed to finish)..."
$COMPOSE stop app

echo "Restoring the database..."
$COMPOSE exec -T db pg_restore -U renewals -d renewals --clean --if-exists --no-owner --exit-on-error < "$db_file"

if [ -n "$data_file" ]; then
  echo "Restoring the data directory..."
  $COMPOSE run --rm --no-deps -T app sh -c 'find /data -mindepth 1 -delete && tar -xzf - -C /data' < "$data_file"
fi

echo "Checking the Activity log chain..."
if ! verify_chain renewals; then
  echo "The Activity log chain check failed after the restore. The app was NOT started. See docs/RUNBOOK.md, 'The Activity log check fails'." >&2
  exit 2
fi

$COMPOSE up -d app
echo "Restored and started. Open /readyz and the Activity screen to confirm."
