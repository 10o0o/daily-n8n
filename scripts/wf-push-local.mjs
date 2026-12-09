#!/usr/bin/env node
import path from "node:path";
import { getProjectRoot, loadEnv, requireEnv } from "./lib/env.mjs";
import {
  buildApiPayload,
  diffWorkflows,
  fetchTargetCredentialMetadata,
  N8nClient,
  readLocalWorkflows,
  resolveCredentialsForTarget,
} from "./lib/n8n-sync.mjs";

const root = getProjectRoot();
const env = loadEnv([path.join(root, ".env")]);
const dryRun = process.argv.includes("--dry-run");
const skipCredMap = process.argv.includes("--skip-cred-map");

async function main() {
  const baseUrl = env.LOCAL_N8N_URL || `http://localhost:${env.LOCAL_N8N_PORT || "5678"}`;
  const apiKey = requireEnv(
    env,
    "LOCAL_N8N_API_KEY",
    "Create an API key in Local n8n -> Settings -> n8n API and put it in .env",
  );

  const workflowsDir = path.join(root, "workflows");
  const localWorkflows = readLocalWorkflows(workflowsDir);
  if (localWorkflows.length === 0) {
    console.log("[wf:push-local] No workflow JSON files found in workflows/. Nothing to push.");
    return;
  }

  const client = new N8nClient(baseUrl, apiKey);
  const remoteWorkflows = await client.listWorkflows();
  const diff = diffWorkflows(localWorkflows, remoteWorkflows);

  console.log(`[wf:push-local] Target: ${baseUrl}`);
  for (const item of diff.create) console.log(`  [CREATE]    ${item.name}`);
  for (const item of diff.update) console.log(`  [UPDATE]    ${item.name} (${item.changedFields.join(", ")})`);
  for (const item of diff.unchanged) console.log(`  [UNCHANGED] ${item.name}`);

  const toApply = [...diff.create, ...diff.update];
  if (toApply.length === 0) {
    console.log("[wf:push-local] Local n8n is already up to date.");
    return;
  }

  let targetCreds = [];
  if (!skipCredMap) {
    targetCreds = fetchTargetCredentialMetadata({
      mode: "local",
      containerName: env.LOCAL_POSTGRES_CONTAINER || "daily-n8n-local-postgres",
    });
  }

  const prepared = [];
  const allMissing = [];
  for (const item of toApply) {
    if (skipCredMap) {
      prepared.push({ item, mapped: item.local });
    } else {
      const { workflow: mapped, missing } = resolveCredentialsForTarget(item.local, targetCreds);
      allMissing.push(...missing);
      prepared.push({ item, mapped });
    }
  }

  if (allMissing.length > 0) {
    console.error("[wf:push-local] Missing credentials in local n8n:");
    for (const m of allMissing) {
      console.error(`  - Workflow "${m.workflowName}" / Node "${m.nodeName}": "${m.credName}" (${m.credType})`);
    }
    process.exit(1);
  }

  if (dryRun) {
    console.log("[wf:push-local] Dry run complete. No changes applied.");
    return;
  }

  for (const { item, mapped } of prepared) {
    const payload = buildApiPayload(mapped);
    if (!item.id) {
      const created = await client.createWorkflow(payload);
      console.log(`  -> Created "${mapped.name}" (id=${created.id})`);
      if (mapped.active) {
        await client.setActive(created.id, true);
      }
    } else {
      await client.updateWorkflow(item.id, payload);
      console.log(`  -> Updated "${mapped.name}" (id=${item.id})`);
      if (Boolean(item.remote?.active) !== Boolean(mapped.active)) {
        await client.setActive(item.id, Boolean(mapped.active));
      }
    }
  }

  console.log("[wf:push-local] Done.");
}

main().catch((err) => {
  console.error(`[wf:push-local] Error: ${err.message}`);
  process.exit(1);
});
