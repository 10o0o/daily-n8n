#!/usr/bin/env bash
set -euo pipefail

SSH_HOST="${DEPLOY_SSH_HOST:-my-cloud}"
REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/opt/daily-n8n}"
CRON_TAG="# daily-n8n-postgres-backup"

echo "[cron] Installing daily Postgres backup cron on ${SSH_HOST} (04:00 KST / 19:00 UTC)..."
ssh -o ConnectTimeout=10 -o BatchMode=yes "$SSH_HOST" "
  set -euo pipefail
  TZ_NAME=\$(date +%Z)
  if [[ \"\$TZ_NAME\" == 'KST' ]]; then
    SCHEDULE='0 4 * * *'
  else
    SCHEDULE='0 19 * * *'
  fi

  CRON_LINE=\"\${SCHEDULE} ${REMOTE_DIR}/infra/backup-postgres.sh >> ${REMOTE_DIR}/backups/backup.log 2>&1 ${CRON_TAG}\"
  (crontab -l 2>/dev/null | grep -v '${CRON_TAG}' || true; echo \"\$CRON_LINE\") | crontab -
  echo '[cron] Active crontab entry:'
  crontab -l | grep '${CRON_TAG}'
"
