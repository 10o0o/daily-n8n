#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -f "${ROOT_DIR}/.env.prod" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT_DIR}/.env.prod"
  set +a
fi

SSH_HOST="${DEPLOY_SSH_HOST:-my-cloud}"
REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/opt/daily-n8n}"

ssh -o BatchMode=yes "$SSH_HOST" "
  set -euo pipefail
  '${REMOTE_DIR}/infra/backup-postgres.sh'
  ls -lh '${REMOTE_DIR}/backups' | tail -n 10
"
