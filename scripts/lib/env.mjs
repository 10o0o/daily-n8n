import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Parse a simple KEY=VALUE .env file without external dependencies.
 */
export function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const content = fs.readFileSync(filePath, "utf8");
  const result = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    result[key] = value;
  }

  return result;
}

/**
 * Load environment variables from one or more files, allowing process.env to override.
 */
export function loadEnv(filePaths) {
  const merged = {};
  for (const filePath of filePaths) {
    Object.assign(merged, parseEnvFile(filePath));
  }
  return { ...merged, ...process.env };
}

export function getProjectRoot() {
  return path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
}

export function requireEnv(env, key, hint = "") {
  const val = env[key];
  if (!val || !String(val).trim()) {
    const suffix = hint ? ` (${hint})` : "";
    throw new Error(`Missing required environment variable: ${key}${suffix}`);
  }
  return String(val).trim();
}
