#!/usr/bin/env bash
set -euo pipefail

SSH_HOST="${DEPLOY_SSH_HOST:-my-cloud}"
CADDYFILE="${CADDYFILE_PATH:-/opt/oraeweb/infra/my-cloud/Caddyfile}"
N8N_HOST="${N8N_HOST:-n8n.oraeweb.com}"
SNIPPET_REMOTE="/opt/daily-n8n/infra/caddy-n8n.snippet.Caddyfile"

echo "[caddy] Configuring ${N8N_HOST} in ${SSH_HOST}:${CADDYFILE}..."
ssh -o ConnectTimeout=10 -o BatchMode=yes "$SSH_HOST" "
  set -euo pipefail
  BACKUP=\"/opt/daily-n8n/backups/Caddyfile.bak.\$(date +%Y%m%d-%H%M%S)\"
  cp '${CADDYFILE}' \"\$BACKUP\"
  echo \"[caddy] Backed up Caddyfile to \$BACKUP\"

  if grep -q '${N8N_HOST}' '${CADDYFILE}'; then
    echo '[caddy] ${N8N_HOST} block already exists in Caddyfile.'
  else
    printf '\n' >> '${CADDYFILE}'
    cat '${SNIPPET_REMOTE}' >> '${CADDYFILE}'
    echo '[caddy] Appended ${N8N_HOST} block to Caddyfile.'
  fi

  docker exec oraeweb-caddy caddy validate --config /etc/caddy/Caddyfile
  docker exec oraeweb-caddy caddy reload --config /etc/caddy/Caddyfile
  echo '[caddy] Reloaded oraeweb-caddy successfully.'
"
