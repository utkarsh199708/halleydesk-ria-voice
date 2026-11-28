#!/usr/bin/env bash
# Back up the database (pg_dump, custom format) and the data directory (audio cache,
# recordings) into dated files, then delete the oldest beyond the retention count.
#
#   ./backup.sh                       from the deploy directory
#   BACKUP_DIR=/srv/backups KEEP=30 ./backup.sh
#
# Settings (environment): BACKUP_DIR (default ./backups), KEEP (how many of each kind to
# keep, default 14), COMPOSE (default "docker compose").
#
# The files hold personal data (phone numbers only in encrypted form, but names, policies,
# transcripts and recordings in the clear). They are created readable by the owner only.
# Copy them off this machine, and keep DATA_KEY somewhere else: a backup without the key
# cannot give back the phone numbers.
set -euo pipefail

cd "$(dirname "$0")"
COMPOSE=${COMPOSE:-docker compose}
BACKUP_DIR=${BACKUP_DIR:-./backups}
KEEP=${KEEP:-14}

case "$KEEP" in ''|*[!0-9]*) echo "KEEP must be a whole number, for example 14." >&2; exit 1;; esac
if [ "$KEEP" -lt 1 ]; then echo "KEEP must be at least 1." >&2; exit 1; fi

umask 077
mkdir -p "$BACKUP_DIR"
stamp=$(TZ=Asia/Kolkata date +%Y-%m-%d_%H%M%S)
db_file="$BACKUP_DIR/db-$stamp.dump"
data_file="$BACKUP_DIR/data-$stamp.tar.gz"

cleanup_partial() { rm -f "$db_file.partial" "$data_file.partial"; }
trap cleanup_partial EXIT

echo "Database: dumping to $db_file"
$COMPOSE exec -T db pg_dump -U renewals -d renewals --format=custom --no-owner > "$db_file.partial"
# the archive must be readable by pg_restore before it counts as a backup
$COMPOSE exec -T db pg_restore --list < "$db_file.partial" > /dev/null
mv "$db_file.partial" "$db_file"

echo "Data directory: archiving to $data_file"
$COMPOSE run --rm --no-deps -T app tar -C /data -czf - . > "$data_file.partial"
gzip -t "$data_file.partial"
mv "$data_file.partial" "$data_file"

# Retention: newest first, skip the first KEEP, delete the rest. File names sort by date.
prune() {
  local pattern=$1 i=0 f
  for f in $(ls -1 "$BACKUP_DIR"/$pattern 2>/dev/null | sort -r); do
    i=$((i + 1))
    if [ "$i" -gt "$KEEP" ]; then rm -f -- "$f"; echo "Removed old backup $f"; fi
  done
}
prune 'db-*.dump'
prune 'data-*.tar.gz'

echo "Done: $db_file ($(du -h "$db_file" | cut -f1)) and $data_file ($(du -h "$data_file" | cut -f1))."
echo "Copy them off this machine, and keep DATA_KEY safe elsewhere."
