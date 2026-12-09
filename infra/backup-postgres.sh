#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/daily-n8n/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
CONTAINER_NAME="${POSTGRES_CONTAINER:-daily-n8n-postgres}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="${BACKUP_DIR}/n8n-postgres-${TIMESTAMP}.sql.gz"

docker exec "$CONTAINER_NAME" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl' \
  | gzip -9 > "$OUT_FILE"

chmod 600 "$OUT_FILE"

# Prune backups older than RETENTION_DAYS
find "$BACKUP_DIR" -type f -name "n8n-postgres-*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[backup-postgres] Saved: $OUT_FILE ($(du -h "$OUT_FILE" | awk '{print $1}'))"
