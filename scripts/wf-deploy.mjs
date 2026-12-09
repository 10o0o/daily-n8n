#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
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
const dotfilesSecretsEnv = path.join(os.homedir(), ".local/share/dotfiles-secrets/api-credentials.env");
const env = loadEnv([dotfilesSecretsEnv, path.join(root, ".env"), path.join(root, ".env.prod")]);
const dryRun = process.argv.includes("--dry-run");
const prune = process.argv.includes("--prune");
const skipCredMap = process.argv.includes("--skip-cred-map");

function timestampLabel() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function main() {
  const baseUrl = env.PROD_N8N_URL || `https://${env.N8N_HOST || "n8n.oraeweb.com"}`;
  const sshHost = env.DEPLOY_SSH_HOST || "my-cloud";
  const apiKey =
    env.PROD_N8N_API_KEY ||
    env.N8N_API_KEY ||
    requireEnv(
      env,
      "PROD_N8N_API_KEY",
      "Create an API key in Prod n8n -> Settings -> n8n API and put it in .env.prod (or N8N_API_KEY in ~/.local/share/dotfiles-secrets/api-credentials.env)",
    );

  const workflowsDir = path.join(root, "workflows");
  const localWorkflows = readLocalWorkflows(workflowsDir);

  const client = new N8nClient(baseUrl, apiKey);
  const remoteWorkflows = await client.listWorkflows();
  const diff = diffWorkflows(localWorkflows, remoteWorkflows);

  console.log(`[wf:deploy] Target: ${baseUrl}${dryRun ? " (DRY RUN)" : ""}`);
  for (const item of diff.create) {
    console.log(`  [CREATE]      ${item.name} (active=${item.local.active})`);
  }
  for (const item of diff.update) {
    console.log(`  [UPDATE]      ${item.name} (changed: ${item.changedFields.join(", ")})`);
  }
  for (const item of diff.unchanged) {
    console.log(`  [UNCHANGED]   ${item.name}`);
  }
  for (const item of diff.remoteOnly) {
    const action = prune ? "DELETE (--prune)" : "PRESERVED (not in Git; pass --prune to delete)";
    console.log(`  [REMOTE-ONLY] ${item.name} -> ${action}`);
  }

  const toApply = [...diff.create, ...diff.update];
  const hasMutations = toApply.length > 0 || (prune && diff.remoteOnly.length > 0);
  if (!hasMutations) {
    console.log("[wf:deploy] No changes to deploy.");
    return;
  }

  // Resolve credential references by name against prod Postgres metadata (id, name, type ONLY)
  let targetCreds = [];
  const needsCreds = toApply.some((item) =>
    (item.local.nodes || []).some(
      (n) => n.credentials && Object.keys(n.credentials).length > 0,
    ),
  );

  if (needsCreds && !skipCredMap) {
    console.log(`[wf:deploy] Fetching credential metadata (id/name/type) from ${sshHost}...`);
    targetCreds = fetchTargetCredentialMetadata({
      mode: "prod",
      sshHost,
      containerName: env.PROD_POSTGRES_CONTAINER || "daily-n8n-postgres",
    });
  }

  const prepared = [];
  const allMissing = [];
  for (const item of toApply) {
    if (!needsCreds || skipCredMap) {
      prepared.push({ item, mapped: item.local });
    } else {
      const { workflow: mapped, missing } = resolveCredentialsForTarget(item.local, targetCreds);
      allMissing.push(...missing);
      prepared.push({ item, mapped });
    }
  }

  if (allMissing.length > 0) {
    console.error("\n[wf:deploy] Aborted: missing credentials in production n8n!");
    console.error(`Create these credentials in ${baseUrl} UI with the exact same name first:`);
    for (const m of allMissing) {
      console.error(`  - "${m.credName}" (type: ${m.credType}) — required by "${m.workflowName}" / "${m.nodeName}"`);
    }
    process.exit(1);
  }

  if (dryRun) {
    console.log("[wf:deploy] Dry run passed (diff + credential check OK). No changes applied.");
    return;
  }

  // Snapshot current prod workflows before mutating
  const backupDir = path.join(root, ".backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `prod-workflows-${timestampLabel()}.json`);
  fs.writeFileSync(backupFile, `${JSON.stringify(remoteWorkflows, null, 2)}\n`, "utf8");
  console.log(`[wf:deploy] Saved pre-deploy snapshot: ${path.relative(root, backupFile)}`);

  // Apply creates and updates
  for (const { item, mapped } of prepared) {
    const payload = buildApiPayload(mapped);
    if (!item.id) {
      const created = await client.createWorkflow(payload);
      console.log(`  -> Created "${mapped.name}" (id=${created.id})`);
      if (mapped.active) {
        try {
          await client.setActive(created.id, true);
          console.log(`     Activated "${mapped.name}"`);
        } catch (err) {
          console.warn(`     Warning: could not activate "${mapped.name}": ${err.message}`);
        }
      }
    } else {
      await client.updateWorkflow(item.id, payload);
      console.log(`  -> Updated "${mapped.name}" (id=${item.id})`);
      const remoteActive = Boolean(item.remote?.active);
      const desiredActive = Boolean(mapped.active);
      if (remoteActive !== desiredActive) {
        try {
          await client.setActive(item.id, desiredActive);
          console.log(`     ${desiredActive ? "Activated" : "Deactivated"} "${mapped.name}"`);
        } catch (err) {
          console.warn(`     Warning: could not toggle active state for "${mapped.name}": ${err.message}`);
        }
      }
    }
  }

  if (prune && diff.remoteOnly.length > 0) {
    for (const item of diff.remoteOnly) {
      if (item.active) {
        await client.setActive(item.id, false);
      }
      await client.deleteWorkflow(item.id);
      console.log(`  -> Pruned remote-only workflow "${item.name}" (id=${item.id})`);
    }
  }

  console.log("[wf:deploy] Deployment complete.");
}

main().catch((err) => {
  console.error(`[wf:deploy] Error: ${err.message}`);
  process.exit(1);
});
