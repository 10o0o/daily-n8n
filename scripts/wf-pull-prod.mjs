#!/usr/bin/env node
import os from "node:os";
import path from "node:path";
import { getProjectRoot, loadEnv, requireEnv } from "./lib/env.mjs";
import { N8nClient, writeLocalWorkflows } from "./lib/n8n-sync.mjs";

const root = getProjectRoot();
const dotfilesSecretsEnv = path.join(os.homedir(), ".local/share/dotfiles-secrets/api-credentials.env");
const env = loadEnv([dotfilesSecretsEnv, path.join(root, ".env"), path.join(root, ".env.prod")]);
const cleanRemoved = process.argv.includes("--clean");

async function main() {
  const baseUrl = env.PROD_N8N_URL || `https://${env.N8N_HOST || "n8n.oraeweb.com"}`;
  const apiKey =
    env.PROD_N8N_API_KEY ||
    env.N8N_API_KEY ||
    requireEnv(
      env,
      "PROD_N8N_API_KEY",
      "Create an API key in Prod n8n -> Settings -> n8n API and put it in .env.prod (or N8N_API_KEY in ~/.local/share/dotfiles-secrets/api-credentials.env)",
    );

  const client = new N8nClient(baseUrl, apiKey);
  const workflows = await client.listWorkflows();
  const workflowsDir = path.join(root, "workflows");
  const written = writeLocalWorkflows(workflowsDir, workflows, { cleanRemoved });

  console.log(`[wf:pull-prod] Pulled ${written.length} workflow(s) from ${baseUrl}:`);
  for (const file of written) {
    console.log(`  - workflows/${file}`);
  }
  console.log("[wf:pull-prod] Review changes with `git diff workflows/` before committing.");
}

main().catch((err) => {
  console.error(`[wf:pull-prod] Error: ${err.message}`);
  process.exit(1);
});
