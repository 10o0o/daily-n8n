#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== Step 1/2: Deploy Infrastructure ==="
bash scripts/deploy-infra.sh

echo ""
echo "=== Step 2/2: Deploy Workflows ==="
if [[ -f ".env.prod" ]] && grep -Eq '^PROD_N8N_API_KEY=.+' .env.prod; then
  node scripts/wf-deploy.mjs "$@"
elif [[ -n "${PROD_N8N_API_KEY:-}" ]]; then
  node scripts/wf-deploy.mjs "$@"
else
  echo "[deploy] PROD_N8N_API_KEY is not set yet in .env.prod — skipping workflow sync."
  echo "[deploy] Once you create an API key in https://n8n.oraeweb.com -> Settings -> n8n API,"
  echo "[deploy] add PROD_N8N_API_KEY=... to .env.prod and re-run \`npm run wf:deploy\`."
fi
