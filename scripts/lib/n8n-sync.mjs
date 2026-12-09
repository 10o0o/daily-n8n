import { execFileSync } from "node:child_process";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";

// Prefer IPv4 in WSL2 environments where IPv6 routes to Cloudflare AAAA records may be unreachable
dns.setDefaultResultOrder("ipv4first");

/**
 * Deeply sort object keys for deterministic JSON serialization and clean Git diffs.
 */
export function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Normalize an n8n workflow object for clean Git version control:
 * - Keeps portable fields only: name, active, nodes, connections, settings
 * - Strips volatile server metadata (id, updatedAt, versionId, triggerCount, etc.)
 * - Strips environment-specific credential IDs while keeping credential names
 * - Preserves webhookId so webhook URLs stay stable across deploys
 */
export function normalizeWorkflowForGit(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid workflow object");
  }
  if (!raw.name || typeof raw.name !== "string") {
    throw new Error("Workflow is missing a valid string 'name'");
  }

  const nodes = (Array.isArray(raw.nodes) ? raw.nodes : []).map((node) => {
    const cloned = structuredClone(node);
    if (cloned.credentials && typeof cloned.credentials === "object") {
      const cleanCreds = {};
      for (const credType of Object.keys(cloned.credentials).sort()) {
        const ref = cloned.credentials[credType];
        if (ref && typeof ref === "object" && ref.name) {
          cleanCreds[credType] = { name: ref.name };
        }
      }
      cloned.credentials = cleanCreds;
    }
    return cloned;
  });

  const normalized = {
    name: raw.name.trim(),
    active: Boolean(raw.active),
    nodes,
    connections: raw.connections && typeof raw.connections === "object" ? structuredClone(raw.connections) : {},
    settings: raw.settings && typeof raw.settings === "object" ? structuredClone(raw.settings) : {},
  };

  return normalized;
}

/**
 * Build the strict payload accepted by n8n Public REST API v1 POST/PUT /api/v1/workflows.
 * Note: 'active' is read-only on create/update and must be toggled via /activate or /deactivate.
 */
export function buildApiPayload(workflow) {
  return {
    name: workflow.name,
    nodes: workflow.nodes,
    connections: workflow.connections ?? {},
    settings: workflow.settings ?? {},
  };
}

/**
 * Convert a workflow name into a safe deterministic filename (supports Korean + ASCII).
 */
export function slugifyWorkflowName(name) {
  const cleaned = String(name)
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return `${cleaned || "workflow"}.json`;
}

/**
 * Map portable credential references ({ name }) to target environment credential IDs ({ id, name }).
 * Matches by (type, name) first, then falls back to exact name match if unique.
 */
export function resolveCredentialsForTarget(workflow, targetCredentials) {
  const mapped = structuredClone(workflow);
  const missing = [];

  for (const node of mapped.nodes ?? []) {
    if (!node.credentials || typeof node.credentials !== "object") continue;

    for (const [credType, ref] of Object.entries(node.credentials)) {
      if (!ref || typeof ref !== "object" || !ref.name) continue;

      let match = targetCredentials.find(
        (c) => c.type === credType && c.name === ref.name,
      );

      if (!match) {
        const nameMatches = targetCredentials.filter((c) => c.name === ref.name);
        if (nameMatches.length === 1) {
          match = nameMatches[0];
        }
      }

      if (!match) {
        missing.push({
          workflowName: mapped.name,
          nodeName: node.name || "(unnamed node)",
          credType,
          credName: ref.name,
        });
      } else {
        node.credentials[credType] = {
          id: match.id,
          name: match.name,
        };
      }
    }
  }

  return { workflow: mapped, missing };
}

/**
 * Compare local Git workflows against target remote workflows by exact workflow name.
 */
export function diffWorkflows(localWorkflows, remoteWorkflows) {
  const localByName = new Map();
  for (const wf of localWorkflows) {
    const norm = normalizeWorkflowForGit(wf);
    if (localByName.has(norm.name)) {
      throw new Error(`Duplicate workflow name in local workflows/: "${norm.name}"`);
    }
    localByName.set(norm.name, norm);
  }

  const remoteByName = new Map();
  for (const wf of remoteWorkflows) {
    const norm = normalizeWorkflowForGit(wf);
    if (remoteByName.has(norm.name)) {
      throw new Error(`Duplicate workflow name on target n8n: "${norm.name}"`);
    }
    remoteByName.set(norm.name, { raw: wf, normalized: norm });
  }

  const create = [];
  const update = [];
  const unchanged = [];
  const remoteOnly = [];

  for (const [name, localNorm] of localByName.entries()) {
    const remoteEntry = remoteByName.get(name);
    if (!remoteEntry) {
      create.push({ name, local: localNorm });
      continue;
    }

    const changedFields = [];
    for (const field of ["nodes", "connections", "settings", "active"]) {
      const a = JSON.stringify(canonicalize(localNorm[field]));
      const b = JSON.stringify(canonicalize(remoteEntry.normalized[field]));
      if (a !== b) {
        changedFields.push(field);
      }
    }

    if (changedFields.length === 0) {
      unchanged.push({ name, id: remoteEntry.raw.id, local: localNorm });
    } else {
      update.push({
        name,
        id: remoteEntry.raw.id,
        local: localNorm,
        remote: remoteEntry.raw,
        changedFields,
      });
    }
  }

  for (const [name, remoteEntry] of remoteByName.entries()) {
    if (!localByName.has(name)) {
      remoteOnly.push({
        name,
        id: remoteEntry.raw.id,
        active: Boolean(remoteEntry.raw.active),
        remote: remoteEntry.raw,
      });
    }
  }

  return { create, update, unchanged, remoteOnly };
}

/**
 * Read all workflow JSON files from a directory.
 */
export function readLocalWorkflows(workflowsDir) {
  if (!fs.existsSync(workflowsDir)) {
    return [];
  }
  const files = fs
    .readdirSync(workflowsDir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  return files.map((file) => {
    const fullPath = path.join(workflowsDir, file);
    const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    return normalizeWorkflowForGit(parsed);
  });
}

/**
 * Write normalized workflows to workflowsDir cleanly.
 */
export function writeLocalWorkflows(workflowsDir, workflows, { cleanRemoved = false } = {}) {
  fs.mkdirSync(workflowsDir, { recursive: true });

  const writtenFiles = new Set();
  const seenNames = new Set();

  for (const raw of workflows) {
    const norm = normalizeWorkflowForGit(raw);
    if (seenNames.has(norm.name)) {
      throw new Error(`Duplicate workflow name encountered during pull: "${norm.name}"`);
    }
    seenNames.add(norm.name);

    const fileName = slugifyWorkflowName(norm.name);
    if (writtenFiles.has(fileName)) {
      throw new Error(`Filename collision for "${norm.name}" -> "${fileName}"`);
    }
    writtenFiles.add(fileName);

    const fullPath = path.join(workflowsDir, fileName);
    fs.writeFileSync(fullPath, `${JSON.stringify(norm, null, 2)}\n`, "utf8");
  }

  if (cleanRemoved) {
    for (const existing of fs.readdirSync(workflowsDir)) {
      if (existing.endsWith(".json") && !writtenFiles.has(existing)) {
        fs.unlinkSync(path.join(workflowsDir, existing));
      }
    }
  }

  return [...writtenFiles].sort();
}

/**
 * Parse tab-separated credential metadata lines: "<id>\t<name>\t<type>"
 */
export function parseCredentialMetadataRows(tsvOutput) {
  const rows = [];
  for (const line of String(tsvOutput || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [id, name, type] = trimmed.split("\t");
    if (id && name && type) {
      rows.push({ id, name, type });
    }
  }
  return rows;
}

/**
 * Fetch credential metadata (id, name, type ONLY — never encrypted data) from Postgres.
 */
export function fetchTargetCredentialMetadata({ mode, sshHost = "my-cloud", containerName }) {
  const sql = "SELECT id, name, type FROM credentials_entity ORDER BY name;";
  const remoteInner = `docker exec ${containerName} sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -t -A -F "\t" -c "${sql}"'`;

  let output;
  if (mode === "prod") {
    output = execFileSync("ssh", ["-o", "BatchMode=yes", sshHost, remoteInner], {
      encoding: "utf8",
    });
  } else {
    output = execFileSync(
      "docker",
      [
        "exec",
        containerName,
        "sh",
        "-c",
        `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -t -A -F "\t" -c "${sql}"`,
      ],
      { encoding: "utf8" },
    );
  }

  return parseCredentialMetadataRows(output);
}

/**
 * Minimal n8n Public REST API v1 client using Node built-in fetch.
 */
export class N8nClient {
  constructor(baseUrl, apiKey) {
    this.baseUrl = String(baseUrl).replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  async request(method, apiPath, body = undefined) {
    const url = `${this.baseUrl}/api/v1${apiPath}`;
    const headers = {
      "X-N8N-API-KEY": this.apiKey,
      Accept: "application/json",
    };

    const options = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }

    const res = await fetch(url, options);
    const text = await res.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text };
      }
    }

    if (!res.ok) {
      const detail = json?.message || text || res.statusText;
      throw new Error(`n8n API ${method} ${apiPath} failed (${res.status}): ${detail}`);
    }

    return json;
  }

  async listWorkflows() {
    const all = [];
    let cursor = null;

    do {
      const query = cursor
        ? `/workflows?limit=250&cursor=${encodeURIComponent(cursor)}`
        : "/workflows?limit=250";
      const page = await this.request("GET", query);
      if (Array.isArray(page?.data)) {
        all.push(...page.data);
      }
      cursor = page?.nextCursor || null;
    } while (cursor);

    return all;
  }

  async createWorkflow(payload) {
    return this.request("POST", "/workflows", payload);
  }

  async updateWorkflow(id, payload) {
    return this.request("PUT", `/workflows/${encodeURIComponent(id)}`, payload);
  }

  async setActive(id, active) {
    const action = active ? "activate" : "deactivate";
    return this.request("POST", `/workflows/${encodeURIComponent(id)}/${action}`);
  }

  async deleteWorkflow(id) {
    return this.request("DELETE", `/workflows/${encodeURIComponent(id)}`);
  }
}
