#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { getProjectRoot } from "./lib/env.mjs";
import { buildLeadRadarWorkflow } from "./lib/lead-radar.mjs";
import { normalizeWorkflowForGit } from "./lib/n8n-sync.mjs";
import { validateWorkflowJson } from "./lib/repo-check.mjs";

const root = getProjectRoot();
const targetPath = path.join(root, "workflows", "02-oraeweb-lead-radar.json");

const rawWorkflow = buildLeadRadarWorkflow();
const normalized = normalizeWorkflowForGit(rawWorkflow);
const errors = validateWorkflowJson(normalized, "workflows/02-oraeweb-lead-radar.json");

if (errors.length > 0) {
  console.error("[wf:build-lead-radar] Validation failed:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

fs.writeFileSync(targetPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
console.log(`[wf:build-lead-radar] Wrote ${path.relative(root, targetPath)} (${normalized.nodes.length} nodes).`);
