#!/usr/bin/env bash
set -euo pipefail

SSH_HOST="${DEPLOY_SSH_HOST:-my-cloud}"
REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/opt/daily-n8n}"
N8N_HOST="${N8N_HOST:-n8n.oraeweb.com}"
N8N_VERSION="${N8N_VERSION:-3.4.5}"
N8N_PROXY_HOPS="${N8N_PROXY_HOPS:-2}"

echo "[bootstrap:prod] Preparing ${SSH_HOST}:${REMOTE_DIR}..."
ssh -o ConnectTimeout=10 -o BatchMode=yes "$SSH_HOST" "
  set -euo pipefail

  # Clean up temporary ~/n8n if present
  if [ -d ~/n8n ]; then
    echo '[bootstrap:prod] Stopping and removing temporary ~/n8n...'
    cd ~/n8n && docker compose down -v
    cd ~ && rm -rf ~/n8n
  fi

  # Create /opt/daily-n8n owned by ubuntu
  sudo mkdir -p '${REMOTE_DIR}/infra' '${REMOTE_DIR}/backups'
  sudo chown -R ubuntu:ubuntu '${REMOTE_DIR}'

  # Generate server .env once if missing
  if [ ! -f '${REMOTE_DIR}/.env' ]; then
    ENC_KEY=\$(openssl rand -hex 32)
    PG_PASS=\$(openssl rand -hex 24)
    umask 077
    printf '%s\n' \
      'N8N_VERSION=${N8N_VERSION}' \
      'N8N_HOST=${N8N_HOST}' \
      'N8N_PROTOCOL=https' \
      'WEBHOOK_URL=https://${N8N_HOST}/' \
      'N8N_SECURE_COOKIE=true' \
      'N8N_PROXY_HOPS=${N8N_PROXY_HOPS}' \
      \"N8N_ENCRYPTION_KEY=\${ENC_KEY}\" \
      'POSTGRES_DB=n8n' \
      'POSTGRES_USER=n8n' \
      \"POSTGRES_PASSWORD=\${PG_PASS}\" \
      'DAILY_ENV=prod' > '${REMOTE_DIR}/.env'
    chmod 600 '${REMOTE_DIR}/.env'
    echo '[bootstrap:prod] Generated ${REMOTE_DIR}/.env with fresh random keys (chmod 600).'
  else
    echo '[bootstrap:prod] ${REMOTE_DIR}/.env already exists; preserving it.'
  fi
"
