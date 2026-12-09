import fs from "node:fs";
import path from "node:path";

const VOLATILE_TOP_LEVEL_KEYS = ["id", "createdAt", "updatedAt", "versionId", "triggerCount"];

const SECRET_PATTERNS = [
  { name: "OpenAI/Stripe-style secret key", regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: "GitHub token", regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: "GitLab token", regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { name: "Slack token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "Google API key", regex: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { name: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Private key block", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

const N8N_EXPRESSION_RE = /\{\{[\s\S]*?\}\}/g;

/**
 * Check whether a string contains a hardcoded secret outside of n8n {{ ... }} expressions.
 * Returns matched rule name without ever returning the raw secret value.
 */
export function detectHardcodedSecret(text) {
  if (typeof text !== "string" || !text) {
    return null;
  }
  const stripped = text.replace(N8N_EXPRESSION_RE, "");
  for (const rule of SECRET_PATTERNS) {
    if (rule.regex.test(stripped)) {
      return rule.name;
    }
  }
  return null;
}

function scanObjectForSecrets(value, currentPath, findings) {
  if (typeof value === "string") {
    const matched = detectHardcodedSecret(value);
    if (matched) {
      findings.push(`Potential hardcoded secret (${matched}) at ${currentPath} [redacted]`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanObjectForSecrets(item, `${currentPath}[${index}]`, findings));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      scanObjectForSecrets(child, `${currentPath}.${key}`, findings);
    }
  }
}

/**
 * Validate a single parsed n8n workflow JSON object against repository GitOps hygiene rules.
 */
export function validateWorkflowJson(workflow, fileLabel = "workflow.json") {
  const errors = [];

  if (!workflow || typeof workflow !== "object" || Array.isArray(workflow)) {
    return [`${fileLabel}: root value must be a JSON object`];
  }

  if (typeof workflow.name !== "string" || !workflow.name.trim()) {
    errors.push(`${fileLabel}: missing non-empty string "name"`);
  }
  if (!Array.isArray(workflow.nodes)) {
    errors.push(`${fileLabel}: missing array "nodes"`);
  }
  if (!workflow.connections || typeof workflow.connections !== "object" || Array.isArray(workflow.connections)) {
    errors.push(`${fileLabel}: missing object "connections"`);
  }

  for (const key of VOLATILE_TOP_LEVEL_KEYS) {
    if (key in workflow) {
      errors.push(`${fileLabel}: unnormalized volatile field "${key}" found (run wf:pull-local or normalizeWorkflowForGit)`);
    }
  }

  if (Array.isArray(workflow.nodes)) {
    const nodeNames = new Set();
    for (const [idx, node] of workflow.nodes.entries()) {
      const nodeLabel = node?.name || `nodes[${idx}]`;
      if (node?.name) {
        if (nodeNames.has(node.name)) {
          errors.push(`${fileLabel}: duplicate node name "${node.name}"`);
        }
        nodeNames.add(node.name);
      }

      if (node?.credentials && typeof node.credentials === "object") {
        for (const [credType, ref] of Object.entries(node.credentials)) {
          if (ref && typeof ref === "object" && "id" in ref) {
            errors.push(
              `${fileLabel}: node "${nodeLabel}" credential "${credType}" contains environment-specific "id" (keep only "name")`,
            );
          }
        }
      }
    }

    if (workflow.connections && typeof workflow.connections === "object") {
      for (const [sourceName, outputs] of Object.entries(workflow.connections)) {
        if (!nodeNames.has(sourceName)) {
          errors.push(`${fileLabel}: connection references unknown source node "${sourceName}"`);
        }
        if (outputs && typeof outputs === "object") {
          for (const groups of Object.values(outputs)) {
            if (!Array.isArray(groups)) continue;
            for (const links of groups) {
              if (!Array.isArray(links)) continue;
              for (const link of links) {
                if (link?.node && !nodeNames.has(link.node)) {
                  errors.push(`${fileLabel}: connection from "${sourceName}" references unknown target node "${link.node}"`);
                }
              }
            }
          }
        }
      }
    }
  }

  const secretFindings = [];
  scanObjectForSecrets(workflow, "$", secretFindings);
  for (const msg of secretFindings) {
    errors.push(`${fileLabel}: ${msg}`);
  }

  return errors;
}

/**
 * Recursively collect files with matching extension while skipping heavy/ignored directories.
 */
export function collectFilesByExtension(dirPath, ext, results = []) {
  if (!fs.existsSync(dirPath)) {
    return results;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".backups") {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectFilesByExtension(full, ext, results);
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results.sort();
}
