#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SYNC_ENV=false
for arg in "$@"; do
  if [[ "$arg" == "--sync-env" ]]; then
    SYNC_ENV=true
  fi
done

# Load prod deployment target settings if .env.prod exists
if [[ -f ".env.prod" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env.prod"
  set +a
fi

SSH_HOST="${DEPLOY_SSH_HOST:-my-cloud}"
REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/opt/daily-n8n}"

echo "[deploy:infra] Syncing infrastructure files to ${SSH_HOST}:${REMOTE_DIR}..."
ssh -o BatchMode=yes "$SSH_HOST" "mkdir -p '${REMOTE_DIR}/infra' '${REMOTE_DIR}/backups'"

scp -q \
  docker-compose.yml \
  docker-compose.prod.yml \
  "${SSH_HOST}:${REMOTE_DIR}/"

scp -q \
  infra/backup-postgres.sh \
  infra/caddy-n8n.snippet.Caddyfile \
  "${SSH_HOST}:${REMOTE_DIR}/infra/"

if [[ "$SYNC_ENV" == "true" ]]; then
  if [[ ! -f ".env.prod" ]]; then
    echo "[deploy:infra] ERROR: --sync-env requested but .env.prod not found locally." >&2
    exit 1
  fi
  if grep -Eq 'replace-with-' .env.prod; then
    echo "[deploy:infra] ERROR: .env.prod still contains placeholder values (replace-with-*)." >&2
    exit 1
  fi
  echo "[deploy:infra] Syncing local .env.prod -> ${SSH_HOST}:${REMOTE_DIR}/.env"
  scp -q .env.prod "${SSH_HOST}:${REMOTE_DIR}/.env"
  ssh -o BatchMode=yes "$SSH_HOST" "chmod 600 '${REMOTE_DIR}/.env'"
else
  echo "[deploy:infra] Preserving existing ${REMOTE_DIR}/.env on server (pass --sync-env to overwrite)."
fi

echo "[deploy:infra] Starting/updating containers on ${SSH_HOST}..."
ssh -o BatchMode=yes "$SSH_HOST" "
  set -euo pipefail
  chmod +x '${REMOTE_DIR}/infra/backup-postgres.sh'
  cd '${REMOTE_DIR}'
  if [[ ! -f .env ]]; then
    echo 'ERROR: ${REMOTE_DIR}/.env does not exist on server.' >&2
    exit 1
  fi
  docker compose -f docker-compose.yml -f docker-compose.prod.yml pull
  docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
  echo '[deploy:infra] Waiting for daily-n8n healthcheck...'
  for i in \$(seq 1 30); do
    STATUS=\$(docker inspect -f '{{.State.Health.Status}}' daily-n8n 2>/dev/null || echo 'starting')
    if [[ \"\$STATUS\" == 'healthy' ]]; then
      echo '[deploy:infra] daily-n8n is healthy!'
      exit 0
    fi
    sleep 2
  done
  echo '[deploy:infra] Warning: daily-n8n did not report healthy within 60s; check logs.' >&2
  docker logs --tail 30 daily-n8n
  exit 1
"
