#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getProjectRoot } from "./lib/env.mjs";
import { collectFilesByExtension, validateWorkflowJson } from "./lib/repo-check.mjs";

const root = getProjectRoot();
const errors = [];

// 1. Syntax-check all .mjs files under scripts/, services/, tests/
const codeRoots = ["scripts", "services", "tests"].map((dir) => path.join(root, dir));
const mjsFiles = codeRoots.flatMap((dir) => collectFilesByExtension(dir, ".mjs"));

for (const file of mjsFiles) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : err.message;
    errors.push(`Syntax error in ${path.relative(root, file)}:\n${stderr}`);
  }
}

// 2. Validate all workflows/*.json files (if any)
const workflowsDir = path.join(root, "workflows");
const workflowFiles = collectFilesByExtension(workflowsDir, ".json");
const seenNames = new Map();

for (const file of workflowFiles) {
  const rel = path.relative(root, file);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    errors.push(`${rel}: invalid JSON (${err.message})`);
    continue;
  }

  const wfErrors = validateWorkflowJson(parsed, rel);
  errors.push(...wfErrors);

  if (typeof parsed?.name === "string" && parsed.name.trim()) {
    const key = parsed.name.trim();
    if (seenNames.has(key)) {
      errors.push(`${rel}: duplicate workflow name "${key}" (already defined in ${seenNames.get(key)})`);
    } else {
      seenNames.set(key, rel);
    }
  }
}

if (errors.length > 0) {
  console.error(`[lint:repo] Failed with ${errors.length} issue(s):`);
  for (const issue of errors) {
    console.error(`  - ${issue}`);
  }
  process.exit(1);
}

console.log(
  `[lint:repo] OK — checked ${mjsFiles.length} .mjs file(s) and ${workflowFiles.length} workflow JSON file(s).`,
);
