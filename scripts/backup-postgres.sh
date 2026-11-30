#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
umask 077
OUT_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT_DIR/folhaagenda-$STAMP.dump"
if [[ -e "$FILE" || -e "$FILE.sha256" ]]; then
  FILE="$OUT_DIR/folhaagenda-$STAMP-$$.dump"
fi
CHECKSUM_FILE="$FILE.sha256"
trap 'rm -f -- "$FILE" "$CHECKSUM_FILE"' ERR

pg_dump --format=custom --no-owner --no-privileges --file="$FILE" "$DATABASE_URL"
pg_restore --list "$FILE" >/dev/null
sha256sum -- "$FILE" > "$CHECKSUM_FILE"
chmod 600 "$FILE" "$CHECKSUM_FILE"
trap - ERR
echo "Backup created: $FILE"
echo "Checksum created: $CHECKSUM_FILE"
