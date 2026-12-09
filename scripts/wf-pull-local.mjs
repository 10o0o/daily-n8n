#!/usr/bin/env node
import path from "node:path";
import { getProjectRoot, loadEnv, requireEnv } from "./lib/env.mjs";
import { N8nClient, writeLocalWorkflows } from "./lib/n8n-sync.mjs";

const root = getProjectRoot();
const env = loadEnv([path.join(root, ".env")]);
const cleanRemoved = process.argv.includes("--clean");

async function main() {
  const baseUrl = env.LOCAL_N8N_URL || `http://localhost:${env.LOCAL_N8N_PORT || "5678"}`;
  const apiKey = requireEnv(
    env,
    "LOCAL_N8N_API_KEY",
    "Create an API key in Local n8n -> Settings -> n8n API and put it in .env",
  );

  const client = new N8nClient(baseUrl, apiKey);
  const workflows = await client.listWorkflows();
  const workflowsDir = path.join(root, "workflows");
  const written = writeLocalWorkflows(workflowsDir, workflows, { cleanRemoved });

  console.log(`[wf:pull-local] Pulled ${written.length} workflow(s) from ${baseUrl}:`);
  for (const file of written) {
    console.log(`  - workflows/${file}`);
  }
}

main().catch((err) => {
  console.error(`[wf:pull-local] Error: ${err.message}`);
  process.exit(1);
});
