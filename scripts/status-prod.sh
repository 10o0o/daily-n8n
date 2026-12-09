#!/usr/bin/env bash
set -euo pipefail

SSH_HOST="${DEPLOY_SSH_HOST:-my-cloud}"
REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/opt/daily-n8n}"

ssh -o ConnectTimeout=8 -o BatchMode=yes "$SSH_HOST" "
  echo '=== Containers ==='
  docker ps --filter 'name=daily-n8n' --filter 'name=oraeweb-caddy' --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
  echo ''
  echo '=== Port 5678 Exposure Check ==='
  ss -tulpn 2>&1 | grep ':5678 ' || echo 'Port 5678 is NOT exposed externally (OK)'
  echo ''
  echo '=== Recent Backups ==='
  ls -lh '${REMOTE_DIR}/backups' 2>/dev/null | tail -n 5
"
