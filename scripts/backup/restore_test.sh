#!/usr/bin/env bash
set -euo pipefail

# Verified restore procedure (L13) — restores an AES-256 encrypted pg_dump into a scratch Postgres database.
if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <encrypted_dump_path.dump.enc> <target_scratch_database_url>"
  exit 1
fi

ENC_FILE="$1"
TARGET_DB_URL="$2"

if [[ -z "${BACKUP_ENCRYPTION_KEY:-}" ]]; then
  echo "Error: BACKUP_ENCRYPTION_KEY environment variable is required."
  exit 1
fi

TMP_DUMP="$(mktemp /tmp/lifeback_restore_XXXXXX.dump)"
trap 'rm -f "$TMP_DUMP"' EXIT

START_TS=$(date +%s)
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_ENCRYPTION_KEY -in "$ENC_FILE" -out "$TMP_DUMP"
pg_restore --clean --if-exists --no-owner --no-acl -d "$TARGET_DB_URL" "$TMP_DUMP"
psql "$TARGET_DB_URL" -c "SELECT count(*) AS users_count FROM users; SELECT count(*) AS laps_count FROM detox_laps;"
END_TS=$(date +%s)

echo "Restore completed in $((END_TS - START_TS))s."
