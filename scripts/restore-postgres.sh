#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
DUMP_FILE="${1:?Usage: scripts/restore-postgres.sh /path/to/backup.dump}"

if [[ ! -f "$DUMP_FILE" ]]; then
  echo "Backup file not found: $DUMP_FILE" >&2
  exit 1
fi

pg_restore --list "$DUMP_FILE" >/dev/null
if [[ -f "$DUMP_FILE.sha256" ]]; then
  (cd "$(dirname "$DUMP_FILE")" && sha256sum --check "$(basename "$DUMP_FILE").sha256")
fi

read -r -p "This will restore data into DATABASE_URL. Type RESTORE to continue: " CONFIRM
[[ "$CONFIRM" == "RESTORE" ]] || { echo "Restore cancelled."; exit 1; }

pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" "$DUMP_FILE"
echo "Restore completed from: $DUMP_FILE"
