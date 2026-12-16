#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { canonicalize, normalizeWorkflowForGit } from "./lib/n8n-sync.mjs";
import { validateWorkflowJson } from "./lib/repo-check.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const MEETING_LIB_DIR = path.join(__dirname, "lib", "meeting");
const WORKFLOWS_DIR = path.join(PROJECT_ROOT, "workflows");

export const WORKFLOW_NAME = "02-meeting-transcribe-summarize";
export const WORKFLOW_FILENAME = `${WORKFLOW_NAME}.json`;

const CREDENTIAL_NAMES = Object.freeze({
  drive: "Google Drive account",
  gemini: "Gemini API Key",
  discord: "Discord Webhook account",
});

const MODULE_DEPS = Object.freeze({
  config: [],
  ingest: ["config"],
  "gemini-files": [],
  "transcript-merge": ["config"],
  transcribe: ["config", "gemini-files", "transcript-merge"],
  masking: ["transcript-merge"],
  summarize: ["config", "transcribe"],
  markdown: ["config", "masking", "summarize"],
  discord: ["masking"],
});

const PATH_SHIM = `const path = {
  extname(filePath) {
    if (typeof filePath !== "string") return "";
    const normalized = filePath.replace(/\\\\/g, "/");
    const base = normalized.slice(normalized.lastIndexOf("/") + 1);
    const dot = base.lastIndexOf(".");
    return dot > 0 ? base.slice(dot) : "";
  },
};`;

function deterministicUuid(seed) {
  const hex = createHash("sha256").update(`daily-n8n:${WORKFLOW_NAME}:${seed}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function toModVar(moduleName) {
  return `__m_${moduleName.replace(/[^a-zA-Z0-9]/g, "_")}`;
}

function resolveModuleOrder(requestedModules) {
  const ordered = [];
  const visited = new Set();

  function visit(name) {
    if (visited.has(name)) return;
    visited.add(name);
    const deps = MODULE_DEPS[name];
    if (!deps) {
      throw new Error(`Unknown meeting library module: "${name}"`);
    }
    for (const dep of deps) {
      visit(dep);
    }
    ordered.push(name);
  }

  for (const mod of requestedModules) {
    visit(mod);
  }
  return ordered;
}

function transformEsmToIife(moduleName, source) {
  const localBindings = [];
  let transformed = source.replace(
    /^import\s+([\s\S]*?)\s+from\s+["']([^"']+)["'];?\s*$/gm,
    (_full, clause, specifier) => {
      if (specifier === "node:path") {
        return "";
      }
      const match = /^\.\/([a-z0-9-]+)\.mjs$/i.exec(specifier);
      if (!match) {
        throw new Error(`Unsupported import "${specifier}" in ${moduleName}.mjs`);
      }
      const depVar = toModVar(match[1]);
      const cleanedClause = clause.replace(/\s+/g, " ").trim();
      localBindings.push(`const ${cleanedClause} = ${depVar};`);
      return "";
    },
  );

  const exportedNames = [];
  transformed = transformed.replace(
    /^export\s+(const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_full, keyword, ident) => {
      exportedNames.push(ident);
      return `${keyword} ${ident}`;
    },
  );

  const modVar = toModVar(moduleName);
  const bodyLines = [...localBindings, transformed.trim(), `return { ${exportedNames.join(", ")} };`];
  return `const ${modVar} = (() => {\n${bodyLines.join("\n")}\n})();`;
}

const moduleSourceCache = new Map();

function readMeetingModuleSource(moduleName) {
  if (!moduleSourceCache.has(moduleName)) {
    const filePath = path.join(MEETING_LIB_DIR, `${moduleName}.mjs`);
    moduleSourceCache.set(moduleName, fs.readFileSync(filePath, "utf8"));
  }
  return moduleSourceCache.get(moduleName);
}

function bundleMeetingModules(moduleNames, mainBody) {
  const ordered = resolveModuleOrder(moduleNames);
  const needsPathShim = ordered.some((name) => name === "ingest" || name === "gemini-files");
  const blocks = [];

  if (needsPathShim) {
    blocks.push(PATH_SHIM);
  }
  for (const name of ordered) {
    blocks.push(transformEsmToIife(name, readMeetingModuleSource(name)));
  }

  blocks.push(
    `function safeLast(nodeName) {\n  try {\n    return $(nodeName).last()?.json ?? null;\n  } catch {\n    return null;\n  }\n}\nfunction safeFirst(nodeName) {\n  try {\n    return $(nodeName).first()?.json ?? null;\n  } catch {\n    return null;\n  }\n}`,
  );
  blocks.push(mainBody.trim());

  return `${blocks.join("\n\n")}\n`;
}

function makeCodeNode(name, position, moduleNames, mainBody, { continueError = false } = {}) {
  const node = {
    parameters: {
      language: "javaScript",
      mode: "runOnceForAllItems",
      jsCode: bundleMeetingModules(moduleNames, mainBody),
    },
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position,
    id: deterministicUuid(name),
    name,
  };
  if (continueError) {
    node.onError = "continueErrorOutput";
  }
  return node;
}

function makeIfBooleanNode(name, position, leftValueExpr) {
  return {
    parameters: {
      conditions: {
        options: {
          caseSensitive: true,
          leftValue: "",
          typeValidation: "strict",
          version: 4,
        },
        conditions: [
          {
            id: deterministicUuid(`cond:${name}`),
            leftValue: leftValueExpr,
            rightValue: "",
            operator: {
              type: "boolean",
              operation: "true",
              singleValue: true,
            },
          },
        ],
        combinator: "and",
      },
      options: {},
    },
    type: "n8n-nodes-base.if",
    typeVersion: 2.4,
    position,
    id: deterministicUuid(name),
    name,
  };
}

function makeWaitNode(name, position, seconds) {
  return {
    parameters: {
      amount: seconds,
      unit: "seconds",
    },
    type: "n8n-nodes-base.wait",
    typeVersion: 1.1,
    position,
    id: deterministicUuid(name),
    name,
  };
}

function makeHttpNode(
  name,
  position,
  {
    method = "GET",
    url,
    auth = "drive",
    queryParams = null,
    headers = null,
    jsonBody = null,
    binaryInputField = null,
    rawBody = null,
    rawContentType = null,
    options = {},
    onError = null,
  },
) {
  const parameters = {
    method,
    url,
    options,
  };

  let credentials = {};
  if (auth === "drive") {
    parameters.authentication = "predefinedCredentialType";
    parameters.nodeCredentialType = "googleDriveOAuth2Api";
    credentials = {
      googleDriveOAuth2Api: { name: CREDENTIAL_NAMES.drive },
    };
  } else if (auth === "gemini") {
    parameters.authentication = "genericCredentialType";
    parameters.genericAuthType = "httpHeaderAuth";
    credentials = {
      httpHeaderAuth: { name: CREDENTIAL_NAMES.gemini },
    };
  }

  if (Array.isArray(queryParams) && queryParams.length > 0) {
    parameters.sendQuery = true;
    parameters.queryParameters = {
      parameters: queryParams,
    };
  }

  if (Array.isArray(headers) && headers.length > 0) {
    parameters.sendHeaders = true;
    parameters.headerParameters = {
      parameters: headers,
    };
  }

  if (jsonBody !== null) {
    parameters.sendBody = true;
    parameters.specifyBody = "json";
    parameters.jsonBody = jsonBody;
  } else if (binaryInputField !== null) {
    parameters.sendBody = true;
    parameters.contentType = "binaryData";
    parameters.inputDataFieldName = binaryInputField;
  } else if (rawBody !== null) {
    parameters.sendBody = true;
    parameters.contentType = "raw";
    parameters.rawContentType = rawContentType || "text/plain";
    parameters.body = rawBody;
  }

  const node = {
    parameters,
    type: "n8n-nodes-base.httpRequest",
    typeVersion: 4.5,
    position,
    id: deterministicUuid(name),
    name,
    credentials,
  };
  if (onError) {
    node.onError = onError;
  }
  return node;
}

function makeDiscordNode(name, position) {
  return {
    parameters: {
      authentication: "webhook",
      content: "={{ $json.discordContent }}",
      options: {},
    },
    type: "n8n-nodes-base.discord",
    typeVersion: 2,
    position,
    id: deterministicUuid(name),
    name,
    onError: "continueRegularOutput",
    credentials: {
      discordWebhookApi: {
        name: CREDENTIAL_NAMES.discord,
      },
    },
  };
}

function addConnection(connections, fromName, toName, outputIndex = 0, inputIndex = 0) {
  if (!connections[fromName]) {
    connections[fromName] = { main: [] };
  }
  const main = connections[fromName].main;
  while (main.length <= outputIndex) {
    main.push([]);
  }
  main[outputIndex].push({
    node: toName,
    type: "main",
    index: inputIndex,
  });
}

const FORMAT_DISCORD_HELPER = `function formatDiscordContent(payload) {
  const embed = payload?.embeds?.[0];
  if (!embed || !Array.isArray(embed.fields)) {
    return payload?.content || "";
  }
  const lines = [
    \`**\${embed.title}**\`,
    ...embed.fields.map((field) => \`- **\${field.name}**: \${field.value}\`),
  ];
  return lines.join("\\n");
}`;

/**
 * Deterministically assemble the full normalized n8n workflow for
 * long-form meeting transcription & privacy-preserving summarization.
 */
export function buildMeetingWorkflow() {
  const nodes = [];
  const connections = {};

  // --- Stage 1: Triggers, Config & Drive State Folder Resolution ---
  nodes.push({
    parameters: {
      rule: {
        interval: [
          {
            field: "minutes",
            minutesInterval: 5,
          },
        ],
      },
    },
    type: "n8n-nodes-base.scheduleTrigger",
    typeVersion: 1.4,
    position: [0, 0],
    id: deterministicUuid("Schedule Trigger"),
    name: "Schedule Trigger",
  });

  nodes.push({
    parameters: {},
    type: "n8n-nodes-base.manualTrigger",
    typeVersion: 1,
    position: [0, 180],
    id: deterministicUuid("Manual Trigger"),
    name: "Manual Trigger",
  });

  nodes.push(
    makeCodeNode(
      "Config",
      [240, 80],
      ["config"],
      `
const { resolveMeetingConfig, escapeDriveQueryValue } = __m_config;
const envSource = typeof $env === "object" && $env !== null ? $env : {};
const config = resolveMeetingConfig(envSource);
if (!config.folders.root) {
  throw new Error("MEETING_ROOT_FOLDER_ID environment variable is required");
}
const startedAtMs = Date.now();
const safeRoot = escapeDriveQueryValue(config.folders.root);

return [
  {
    json: {
      config,
      folders: { ...config.folders },
      startedAtMs,
      startedAtIso: new Date(startedAtMs).toISOString(),
      rootSubfoldersQuery: \`'\${safeRoot}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false\`,
    },
  },
];`,
    ),
  );

  nodes.push(
    makeHttpNode("List Root Subfolders", [480, 80], {
      method: "GET",
      url: "https://www.googleapis.com/drive/v3/files",
      auth: "drive",
      queryParams: [
        { name: "q", value: "={{ $json.rootSubfoldersQuery }}" },
        { name: "fields", value: "files(id,name)" },
        { name: "pageSize", value: "50" },
      ],
    }),
  );

  nodes.push(
    makeCodeNode(
      "Resolve State Folders",
      [720, 80],
      ["config"],
      `
const { buildDriveCreateFolderRequest } = __m_config;
const base = safeFirst("Config");
const subfolders = Array.isArray($input.first()?.json?.files) ? $input.first().json.files : [];
const byName = new Map(subfolders.map((f) => [String(f.name || "").trim(), String(f.id || "").trim()]));

const folders = {
  root: base.folders.root,
  inbox: base.folders.inbox || byName.get("inbox") || "",
  processing: base.folders.processing || byName.get("processing") || "",
  outputs: base.folders.outputs || byName.get("outputs") || "",
  processed: base.folders.processed || byName.get("processed") || "",
  failed: base.folders.failed || byName.get("failed") || "",
};

const needsCreateProcessing = !folders.processing;
const needsCreateFailed = !folders.failed;

return [
  {
    json: {
      ...base,
      folders,
      needsCreateProcessing,
      createProcessingRequest: needsCreateProcessing
        ? buildDriveCreateFolderRequest(folders.root, "processing")
        : null,
      needsCreateFailed,
      createFailedRequest: needsCreateFailed
        ? buildDriveCreateFolderRequest(folders.root, "failed")
        : null,
    },
  },
];`,
    ),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Missing Processing Folder",
      [960, 80],
      "={{ $json.needsCreateProcessing }}",
    ),
  );

  nodes.push(
    makeHttpNode("Create Processing Folder", [1200, -40], {
      method: "POST",
      url: "https://www.googleapis.com/drive/v3/files",
      auth: "drive",
      queryParams: [{ name: "fields", value: "id,name" }],
      jsonBody: "={{ $json.createProcessingRequest.body }}",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Merge Processing Folder",
      [1440, 80],
      [],
      `
const base = safeFirst("Resolve State Folders");
const created = safeFirst("Create Processing Folder");
const folders = {
  ...base.folders,
  processing: base.folders.processing || String(created?.id || "").trim(),
};
return [{ json: { ...base, folders } }];`,
    ),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Missing Failed Folder",
      [1680, 80],
      "={{ $json.needsCreateFailed }}",
    ),
  );

  nodes.push(
    makeHttpNode("Create Failed Folder", [1920, -40], {
      method: "POST",
      url: "https://www.googleapis.com/drive/v3/files",
      auth: "drive",
      queryParams: [{ name: "fields", value: "id,name" }],
      jsonBody: "={{ $json.createFailedRequest.body }}",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Merge Failed Folder",
      [2160, 80],
      ["ingest"],
      `
const { buildDriveListInboxRequest } = __m_ingest;
const base = safeFirst("Merge Processing Folder");
const created = safeFirst("Create Failed Folder");
const folders = {
  ...base.folders,
  failed: base.folders.failed || String(created?.id || "").trim(),
};
const inboxListRequest = buildDriveListInboxRequest(folders.inbox, { pageSize: 50 });
return [{ json: { ...base, folders, inboxPageCount: 0, maxInboxPages: 20, inboxListRequest } }];`,
    ),
  );

  // --- Stage 2: Inbox Discovery, Audio Filter & Duplicate Check ---
  nodes.push(
    makeHttpNode("List Inbox Files", [2400, 80], {
      method: "GET",
      url: "={{ $json.inboxListRequest.query.pageToken ? $json.inboxListRequest.url + '?pageToken=' + encodeURIComponent($json.inboxListRequest.query.pageToken) : $json.inboxListRequest.url }}",
      auth: "drive",
      queryParams: [
        { name: "q", value: "={{ $json.inboxListRequest.query.q }}" },
        { name: "fields", value: "={{ $json.inboxListRequest.query.fields }}" },
        { name: "orderBy", value: "={{ $json.inboxListRequest.query.orderBy }}" },
        { name: "pageSize", value: "={{ String($json.inboxListRequest.query.pageSize) }}" },
      ],
    }),
  );

  nodes.push(
    makeCodeNode(
      "Select Next Inbox Audio",
      [2640, 80],
      ["ingest"],
      `
const { selectNextInboxAudioFile, buildDriveListInboxRequest, buildDriveListOutputsRequest } = __m_ingest;
const base = safeFirst("Merge Failed Folder");
const prevPageState = safeLast("Select Next Inbox Audio");
const incoming = $input.first()?.json || {};
const files = Array.isArray(incoming.files) ? incoming.files : [];
const selection = selectNextInboxAudioFile(files, {
  cooldownSeconds: base.config.cooldownSeconds,
});
const hasCandidate = Boolean(selection.selected);
const nextPageToken = typeof incoming.nextPageToken === "string" ? incoming.nextPageToken.trim() : "";
const inboxPageCount = (prevPageState?.inboxPageCount || 0) + 1;
const maxInboxPages = base.maxInboxPages || 20;
const hasMoreInboxPages = !hasCandidate && Boolean(nextPageToken) && inboxPageCount < maxInboxPages;

return [
  {
    json: {
      ...base,
      hasCandidate,
      hasMoreInboxPages,
      inboxPageCount,
      inboxListRequest: hasMoreInboxPages
        ? buildDriveListInboxRequest(base.folders.inbox, { pageSize: 50, pageToken: nextPageToken })
        : base.inboxListRequest,
      targetFile: selection.selected,
      selectionSummary: {
        eligibleCount: selection.eligibleCount,
        skippedUnsupported: selection.skippedUnsupported,
        skippedCooldown: selection.skippedCooldown,
      },
      outputsListRequest: hasCandidate
        ? buildDriveListOutputsRequest(base.folders.outputs, { targetFile: selection.selected })
        : null,
    },
  },
];`,
    ),
  );

  nodes.push(makeIfBooleanNode("If Audio Found", [2880, 80], "={{ $json.hasCandidate }}"));

  nodes.push(makeIfBooleanNode("If More Inbox Pages", [2880, 260], "={{ $json.hasMoreInboxPages }}"));

  nodes.push({
    parameters: {},
    type: "n8n-nodes-base.noOp",
    typeVersion: 1,
    position: [3120, 260],
    id: deterministicUuid("No Eligible Audio"),
    name: "No Eligible Audio",
  });

  nodes.push(
    makeHttpNode("List Outputs Files", [3120, 80], {
      method: "GET",
      url: "={{ $json.outputsListRequest.url }}",
      auth: "drive",
      queryParams: [
        { name: "q", value: "={{ $json.outputsListRequest.query.q }}" },
        { name: "fields", value: "={{ $json.outputsListRequest.query.fields }}" },
        { name: "pageSize", value: "={{ String($json.outputsListRequest.query.pageSize) }}" },
      ],
    }),
  );

  nodes.push(
    makeCodeNode(
      "Check Duplicate & Plan Claim",
      [3360, 80],
      ["ingest"],
      `
const { evaluateDuplicateAndClaim } = __m_ingest;
const base = safeLast("Select Next Inbox Audio");
const outputFiles = Array.isArray($input.first()?.json?.files) ? $input.first().json.files : [];
const claimPlan = evaluateDuplicateAndClaim(base.targetFile, outputFiles, base.folders);

return [
  {
    json: {
      ...base,
      claimPlan,
      isDuplicate: claimPlan.decision === "SKIP_DUPLICATE",
    },
  },
];`,
    ),
  );

  nodes.push(makeIfBooleanNode("If Duplicate", [3600, 80], "={{ $json.isDuplicate }}"));

  // Duplicate Skip Branch
  nodes.push(
    makeHttpNode("Move Duplicate to Processed", [3840, -140], {
      method: "PATCH",
      url: "={{ $json.claimPlan.moveRequest.url }}",
      auth: "drive",
      queryParams: [
        { name: "addParents", value: "={{ $json.claimPlan.moveRequest.query.addParents }}" },
        { name: "removeParents", value: "={{ $json.claimPlan.moveRequest.query.removeParents }}" },
        { name: "fields", value: "={{ $json.claimPlan.moveRequest.query.fields }}" },
      ],
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Build Discord Duplicate Payload",
      [4080, -140],
      ["discord"],
      `
const { buildDiscordDuplicateSkippedPayload } = __m_discord;
${FORMAT_DISCORD_HELPER}
const base = safeFirst("Check Duplicate & Plan Claim");
const matched = base.claimPlan?.matchedOutput || {};
const durationSeconds = Math.max(0, Math.round((Date.now() - (base.startedAtMs || Date.now())) / 1000));
const matchType = base.claimPlan?.reason === "MATCHED_FILE_ID" ? "FILE_ID" : "MD5";

const payload = buildDiscordDuplicateSkippedPayload({
  sourceFileName: base.targetFile?.name || "",
  existingOutputFileName: matched.name || "",
  existingOutputFileId: matched.id || "",
  existingOutputFileUrl: matched.webViewLink || "",
  matchType,
  durationSeconds,
});

return [
  {
    json: {
      ...payload,
      discordContent: formatDiscordContent(payload),
    },
  },
];`,
    ),
  );

  nodes.push(makeDiscordNode("Discord Duplicate Alert", [4320, -140]));

  // --- Stage 3: Claim to Processing, Download & Gemini Files API Resumable Upload ---
  nodes.push(
    makeHttpNode("Claim File to Processing", [3840, 80], {
      method: "PATCH",
      url: "={{ $json.claimPlan.moveRequest.url }}",
      auth: "drive",
      queryParams: [
        { name: "addParents", value: "={{ $json.claimPlan.moveRequest.query.addParents }}" },
        { name: "removeParents", value: "={{ $json.claimPlan.moveRequest.query.removeParents }}" },
        { name: "fields", value: "={{ $json.claimPlan.moveRequest.query.fields }}" },
      ],
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeHttpNode("Download Audio from Drive", [4080, 80], {
      method: "GET",
      url: "={{ 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent($('Check Duplicate & Plan Claim').first().json.targetFile.id) }}",
      auth: "drive",
      queryParams: [{ name: "alt", value: "media" }],
      options: {
        timeout: 300000,
        response: {
          response: {
            responseFormat: "file",
            outputPropertyName: "data",
          },
        },
      },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Prepare Files Upload Start",
      [4320, 80],
      ["gemini-files"],
      `
const { buildFilesUploadStartRequest } = __m_gemini_files;
const base = safeFirst("Check Duplicate & Plan Claim");
const incoming = $input.first();
const binary = incoming?.binary || {};
const binMeta = binary.data || {};
const rawDriveSize = Number(base.targetFile?.size);
const rawBinSize = Number(binMeta.fileSize);
let sizeBytes =
  Number.isInteger(rawDriveSize) && rawDriveSize > 0
    ? rawDriveSize
    : Number.isInteger(rawBinSize) && rawBinSize > 0
      ? rawBinSize
      : 0;
if (sizeBytes <= 0 && typeof binMeta.data === "string" && binMeta.data.length > 0 && typeof Buffer !== "undefined") {
  sizeBytes = Buffer.from(binMeta.data, "base64").length;
}
if (sizeBytes <= 0) {
  throw new Error("AUDIO_SIZE_UNKNOWN");
}

const uploadStartRequest = buildFilesUploadStartRequest({
  displayName: base.targetFile?.name || "meeting-audio",
  mimeType: base.targetFile?.mimeType || binMeta.mimeType || "",
  numBytes: sizeBytes,
});

return [
  {
    json: {
      ...base,
      sizeBytes,
      uploadStartRequest,
    },
    binary,
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeHttpNode("Gemini Files Upload Start", [4560, 80], {
      method: "POST",
      url: "={{ $json.uploadStartRequest.url }}",
      auth: "gemini",
      headers: [
        { name: "X-Goog-Upload-Protocol", value: "={{ $json.uploadStartRequest.headers['X-Goog-Upload-Protocol'] }}" },
        { name: "X-Goog-Upload-Command", value: "={{ $json.uploadStartRequest.headers['X-Goog-Upload-Command'] }}" },
        {
          name: "X-Goog-Upload-Header-Content-Length",
          value: "={{ $json.uploadStartRequest.headers['X-Goog-Upload-Header-Content-Length'] }}",
        },
        {
          name: "X-Goog-Upload-Header-Content-Type",
          value: "={{ $json.uploadStartRequest.headers['X-Goog-Upload-Header-Content-Type'] }}",
        },
      ],
      jsonBody: "={{ $json.uploadStartRequest.body }}",
      options: {
        timeout: 60000,
        response: {
          response: {
            fullResponse: true,
          },
        },
      },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Prepare Files Upload Finalize",
      [4800, 80],
      ["gemini-files"],
      `
const { extractResumableUploadUrl, buildFilesUploadFinalizeRequest } = __m_gemini_files;
const base = safeFirst("Prepare Files Upload Start");
const startResp = $input.first()?.json || {};
const uploadUrl = extractResumableUploadUrl(startResp.headers);
if (!uploadUrl) {
  throw new Error("FILES_UPLOAD_URL_MISSING");
}

const mimeType = base.uploadStartRequest?.headers?.["X-Goog-Upload-Header-Content-Type"] || "audio/mpeg";
const finalizeRequest = buildFilesUploadFinalizeRequest({
  uploadUrl,
  numBytes: base.sizeBytes,
  mimeType,
});

const downloadedBinary = $("Download Audio from Drive").first()?.binary || {};

return [
  {
    json: {
      ...base,
      finalizeRequest,
    },
    binary: downloadedBinary,
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeHttpNode("Gemini Files Upload Finalize", [5040, 80], {
      method: "PUT",
      url: "={{ $json.finalizeRequest.url }}",
      auth: "gemini",
      headers: [
        { name: "Content-Length", value: "={{ $json.finalizeRequest.headers['Content-Length'] }}" },
        { name: "X-Goog-Upload-Offset", value: "={{ $json.finalizeRequest.headers['X-Goog-Upload-Offset'] }}" },
        { name: "X-Goog-Upload-Command", value: "={{ $json.finalizeRequest.headers['X-Goog-Upload-Command'] }}" },
        { name: "Content-Type", value: "={{ $json.finalizeRequest.headers['Content-Type'] }}" },
      ],
      binaryInputField: "data",
      options: {
        timeout: 600000,
      },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Init File Poll State",
      [5280, 80],
      ["gemini-files"],
      `
const { parseUploadedFileMetadata, buildFilesGetRequest } = __m_gemini_files;
const base = safeFirst("Prepare Files Upload Finalize");
const geminiFile = parseUploadedFileMetadata($input.first()?.json);
const fileGetRequest = buildFilesGetRequest(geminiFile.name);

return [
  {
    json: {
      config: base.config,
      folders: base.folders,
      targetFile: base.targetFile,
      startedAtMs: base.startedAtMs,
      startedAtIso: base.startedAtIso,
      geminiFile,
      fileGetRequest,
      filePollAttempt: 0,
      maxFilePollAttempts: 60,
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeCodeNode(
      "Check Gemini File State",
      [5520, 80],
      ["gemini-files"],
      `
const { evaluateFileState, parseUploadedFileMetadata } = __m_gemini_files;
const prevWait = safeLast("Wait Gemini File Active");
const state = prevWait || safeFirst("Init File Poll State");
const payload = prevWait ? ($input.first()?.json || {}) : state.geminiFile;
const evalResult = evaluateFileState(payload);
const nextAttempt = prevWait ? (state.filePollAttempt || 0) + 1 : 0;

if (evalResult.failed) {
  throw new Error(\`GEMINI_FILE_FAILED: \${evalResult.errorMessage || evalResult.state}\`);
}
if (!evalResult.ready && nextAttempt >= (state.maxFilePollAttempts || 60)) {
  throw new Error("GEMINI_FILE_POLL_TIMEOUT");
}

let geminiFile = state.geminiFile;
if (prevWait && (payload?.name || payload?.file?.name)) {
  geminiFile = parseUploadedFileMetadata(payload);
}

return [
  {
    json: {
      ...state,
      geminiFile,
      filePollAttempt: nextAttempt,
      fileReady: evalResult.ready,
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(makeIfBooleanNode("If Gemini File Ready", [5760, 80], "={{ $json.fileReady }}"));

  nodes.push(makeWaitNode("Wait Gemini File Active", [5760, 280], 5));

  nodes.push(
    makeHttpNode("Poll Gemini File State", [5520, 280], {
      method: "GET",
      url: "={{ $json.fileGetRequest.url }}",
      auth: "gemini",
      options: { timeout: 60000 },
      onError: "continueErrorOutput",
    }),
  );

  // --- Stage 4: Step 1 Transcription Loop (gemini-4-hydrogen, background: true) ---
  nodes.push(
    makeCodeNode(
      "Init Step 1 Transcription",
      [6000, 80],
      ["transcribe"],
      `
const { buildStep1TranscribeRequest } = __m_transcribe;
const state = $input.first()?.json;
const step1Request = buildStep1TranscribeRequest({
  fileUri: state.geminiFile.uri,
  mimeType: state.geminiFile.mimeType || state.targetFile?.mimeType || "",
  fileName: state.targetFile?.name || "",
  model: state.config.models.transcribe,
});

return [
  {
    json: {
      ...state,
      transcribeState: {
        cursor: null,
        collectedWindows: [],
        fallbackTexts: [],
        previousSpeakers: [],
        passCount: 0,
      },
      step1Request,
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeHttpNode("Step 1 Start Interaction", [6240, 80], {
      method: "POST",
      url: "={{ $json.step1Request.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      jsonBody: "={{ $json.step1Request.body }}",
      options: { timeout: 120000 },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Init Step 1 Poll",
      [6480, 80],
      ["transcribe"],
      `
const { buildInteractionGetRequest, buildInteractionDeleteRequest } = __m_transcribe;
const state = safeLast("Advance Step 1 Window") || safeFirst("Init Step 1 Transcription");
const started = $input.first()?.json || {};
const interactionId = typeof started.id === "string" ? started.id.trim() : "";
if (!interactionId) {
  throw new Error("STEP1_INTERACTION_ID_MISSING");
}

return [
  {
    json: {
      ...state,
      activeStage: "STEP1_TRANSCRIBE",
      activeInteractionId: interactionId,
      step1PollAttempt: 0,
      maxStep1PollAttempts: 120,
      step1GetRequest: buildInteractionGetRequest(interactionId),
      step1DeleteRequest: buildInteractionDeleteRequest(interactionId),
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(makeWaitNode("Wait Step 1 Poll", [6720, 80], 10));

  nodes.push(
    makeHttpNode("Step 1 Poll Interaction", [6960, 80], {
      method: "GET",
      url: "={{ $json.step1GetRequest.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      options: { timeout: 120000 },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Evaluate Step 1 Poll",
      [7200, 80],
      ["transcribe"],
      `
const { evaluateInteractionStatus, parseStep1TranscriptResponse } = __m_transcribe;
const state = safeLast("Wait Step 1 Poll");
const interaction = $input.first()?.json || {};
const nextAttempt = (state.step1PollAttempt || 0) + 1;
const timedOut = nextAttempt >= (state.maxStep1PollAttempts || 120);
const statusEval = evaluateInteractionStatus(interaction, { timedOut });

if (statusEval.action === "POLL") {
  return [
    {
      json: {
        ...state,
        step1PollAttempt: nextAttempt,
        step1StillRunning: true,
      },
    },
  ];
}

if (statusEval.action === "CANCEL_AND_FAIL" || statusEval.action === "FAIL" || statusEval.action === "CANCELLED") {
  throw new Error(\`STEP1_\${statusEval.action}: \${statusEval.errorMessage || "transcription failed"}\`);
}

const windowStartSeconds = state.transcribeState?.cursor?.currentWindow?.startSeconds ?? 0;
const parsed = parseStep1TranscriptResponse(interaction, { fallbackStartSeconds: windowStartSeconds });

return [
  {
    json: {
      ...state,
      step1PollAttempt: nextAttempt,
      step1StillRunning: false,
      lastStep1Status: statusEval.status,
      lastStep1Parsed: parsed,
      step1DeleteRequest: statusEval.deleteRequest || state.step1DeleteRequest,
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Step 1 Interaction Still Running",
      [7440, 80],
      "={{ $json.step1StillRunning }}",
    ),
  );

  nodes.push(
    makeHttpNode("Step 1 Delete Interaction", [7680, 80], {
      method: "DELETE",
      url: "={{ $json.step1DeleteRequest.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      options: { timeout: 60000 },
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Advance Step 1 Window",
      [7920, 80],
      ["config", "transcribe", "transcript-merge"],
      `
const { escapeDriveQueryValue } = __m_config;
const { buildStep1TranscribeRequest } = __m_transcribe;
const { stepWindowedTranscriptionState } = __m_transcript_merge;

const state = safeLast("Evaluate Step 1 Poll");
const parsed = state.lastStep1Parsed || { segments: [], reachedEnd: true, rawText: "" };

const transition = stepWindowedTranscriptionState({
  transcribeState: state.transcribeState,
  parsed,
  interactionStatus: state.lastStep1Status,
  config: state.config,
});

if (transition.hasMoreWindows) {
  const step1Request = buildStep1TranscribeRequest({
    fileUri: state.geminiFile.uri,
    mimeType: state.geminiFile.mimeType || state.targetFile?.mimeType || "",
    fileName: state.targetFile?.name || "",
    model: state.config.models.transcribe,
    window: transition.transcribeState.cursor.currentWindow,
    previousSpeakers: transition.transcribeState.previousSpeakers,
  });

  return [
    {
      json: {
        ...state,
        activeInteractionId: null,
        hasMoreStep1Windows: true,
        transcribeState: transition.transcribeState,
        step1Request,
      },
    },
  ];
}

const safeRoot = escapeDriveQueryValue(state.folders.root);
const safeRulesName = escapeDriveQueryValue(state.config.maskingRulesFilename);

return [
  {
    json: {
      config: state.config,
      folders: state.folders,
      targetFile: state.targetFile,
      geminiFile: state.geminiFile,
      startedAtMs: state.startedAtMs,
      startedAtIso: state.startedAtIso,
      activeInteractionId: null,
      hasMoreStep1Windows: false,
      transcribeState: transition.transcribeState,
      mergedTranscript: transition.mergedTranscript,
      maskingRulesQuery: \`'\${safeRoot}' in parents and name = '\${safeRulesName}' and trashed = false\`,
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeIfBooleanNode(
      "If More Step 1 Windows",
      [8160, 80],
      "={{ $json.hasMoreStep1Windows }}",
    ),
  );

  // --- Stage 5: Optional masking-rules.json & Deterministic Privacy Masking ---
  nodes.push(
    makeHttpNode("Find Masking Rules File", [8400, 80], {
      method: "GET",
      url: "https://www.googleapis.com/drive/v3/files",
      auth: "drive",
      queryParams: [
        { name: "q", value: "={{ $json.maskingRulesQuery }}" },
        { name: "fields", value: "files(id,name)" },
        { name: "pageSize", value: "5" },
      ],
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Check Masking Rules Found",
      [8640, 80],
      [],
      `
const files = Array.isArray($input.first()?.json?.files) ? $input.first().json.files : [];
const found = files[0] || null;
return [
  {
    json: {
      hasMaskingRulesFile: Boolean(found?.id),
      maskingRulesFileId: found?.id || "",
    },
  },
];`,
    ),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Masking Rules Exists",
      [8880, 80],
      "={{ $json.hasMaskingRulesFile }}",
    ),
  );

  nodes.push(
    makeHttpNode("Download Masking Rules", [9120, -40], {
      method: "GET",
      url: "={{ 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent($json.maskingRulesFileId) }}",
      auth: "drive",
      queryParams: [{ name: "alt", value: "media" }],
      options: {
        timeout: 30000,
        response: {
          response: {
            responseFormat: "text",
          },
        },
      },
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Apply Privacy Masking",
      [9360, 80],
      ["masking", "summarize"],
      `
const { maskTranscript } = __m_masking;
const { buildStep2SummaryRequest } = __m_summarize;

const base = safeLast("Advance Step 1 Window");
const rulesCheck = safeLast("Check Masking Rules Found");
let rawMaskingRules = null;

if (rulesCheck?.hasMaskingRulesFile === true) {
  const incoming = $input.first()?.json;
  if (typeof incoming === "string") {
    rawMaskingRules = incoming;
  } else if (typeof incoming?.data === "string") {
    rawMaskingRules = incoming.data;
  } else if (typeof incoming?.body === "string") {
    rawMaskingRules = incoming.body;
  } else if (incoming && typeof incoming === "object" && "replacements" in incoming) {
    rawMaskingRules = incoming;
  }
}

const maskedTranscript = maskTranscript({
  segments: base.mergedTranscript?.segments || [],
  text: base.mergedTranscript?.fallbackText || "",
  maskingRules: rawMaskingRules,
});

const step2Request = buildStep2SummaryRequest({
  maskedText: maskedTranscript.text,
  segments: maskedTranscript.segments,
  maskingApplied: maskedTranscript.masking_applied,
  model: base.config.models.summary,
  sourceFileName: base.targetFile?.name || "",
});

return [
  {
    json: {
      config: base.config,
      folders: base.folders,
      targetFile: base.targetFile,
      geminiFile: base.geminiFile,
      startedAtMs: base.startedAtMs,
      startedAtIso: base.startedAtIso,
      maskedTranscript,
      step2Request,
    },
  },
];`,
      { continueError: true },
    ),
  );

  // --- Stage 6: Step 2 Summarization (gemini-4-neon, background: true) ---
  nodes.push(
    makeHttpNode("Step 2 Start Interaction", [9600, 80], {
      method: "POST",
      url: "={{ $json.step2Request.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      jsonBody: "={{ $json.step2Request.body }}",
      options: { timeout: 120000 },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Init Step 2 Poll",
      [9840, 80],
      ["transcribe"],
      `
const { buildInteractionGetRequest, buildInteractionDeleteRequest } = __m_transcribe;
const state = safeLast("Apply Privacy Masking");
const started = $input.first()?.json || {};
const interactionId = typeof started.id === "string" ? started.id.trim() : "";
if (!interactionId) {
  throw new Error("STEP2_INTERACTION_ID_MISSING");
}

return [
  {
    json: {
      ...state,
      activeStage: "STEP2_SUMMARY",
      activeInteractionId: interactionId,
      step2PollAttempt: 0,
      maxStep2PollAttempts: 90,
      step2GetRequest: buildInteractionGetRequest(interactionId),
      step2DeleteRequest: buildInteractionDeleteRequest(interactionId),
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(makeWaitNode("Wait Step 2 Poll", [10080, 80], 5));

  nodes.push(
    makeHttpNode("Step 2 Poll Interaction", [10320, 80], {
      method: "GET",
      url: "={{ $json.step2GetRequest.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      options: { timeout: 120000 },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Evaluate Step 2 Poll",
      [10560, 80],
      ["transcribe", "summarize"],
      `
const { evaluateInteractionStatus } = __m_transcribe;
const { parseStep2SummaryResponse } = __m_summarize;

const state = safeLast("Wait Step 2 Poll");
const interaction = $input.first()?.json || {};
const nextAttempt = (state.step2PollAttempt || 0) + 1;
const timedOut = nextAttempt >= (state.maxStep2PollAttempts || 90);
const statusEval = evaluateInteractionStatus(interaction, { timedOut });

if (statusEval.action === "POLL") {
  return [
    {
      json: {
        ...state,
        step2PollAttempt: nextAttempt,
        step2StillRunning: true,
      },
    },
  ];
}

if (statusEval.action === "CANCEL_AND_FAIL" || statusEval.action === "FAIL" || statusEval.action === "CANCELLED") {
  throw new Error(\`STEP2_\${statusEval.action}: \${statusEval.errorMessage || "summary failed"}\`);
}

const summaryResult = parseStep2SummaryResponse(interaction, {
  fallbackTitle: state.targetFile?.name || "",
});

return [
  {
    json: {
      ...state,
      step2PollAttempt: nextAttempt,
      step2StillRunning: false,
      summaryResult,
      step2DeleteRequest: statusEval.deleteRequest || state.step2DeleteRequest,
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Step 2 Interaction Still Running",
      [10800, 80],
      "={{ $json.step2StillRunning }}",
    ),
  );

  nodes.push(
    makeHttpNode("Step 2 Delete Interaction", [11040, 80], {
      method: "DELETE",
      url: "={{ $json.step2DeleteRequest.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      options: { timeout: 60000 },
      onError: "continueRegularOutput",
    }),
  );

  // --- Stage 7: Render Unified Markdown, Upload Outputs, Move Processed, Cleanup Files API & Discord ---
  nodes.push(
    makeCodeNode(
      "Render Unified Markdown",
      [11280, 80],
      ["ingest", "gemini-files", "markdown"],
      `
const { buildDriveMoveRequest } = __m_ingest;
const { buildFilesDeleteRequest } = __m_gemini_files;
const { renderMeetingMarkdown } = __m_markdown;

const state = safeLast("Evaluate Step 2 Poll");
const processedAt = new Date().toISOString();

const rendered = renderMeetingMarkdown({
  summaryResult: state.summaryResult,
  maskedTranscript: state.maskedTranscript,
  metadata: {
    date: processedAt,
    processedAt,
    sourceFileName: state.targetFile?.name || "",
    sourceFileId: state.targetFile?.id || "",
    sourceMd5: state.targetFile?.md5Checksum || "",
    transcribeModel: state.config.models.transcribe,
    summaryModel: state.config.models.summary,
    pipelineVersion: state.config.pipelineVersion,
  },
});

let boundary = "meeting_md_boundary_v1";
while (rendered.markdown.includes(boundary)) {
  boundary += "_x";
}
const driveMeta = {
  name: rendered.fileName,
  parents: [state.folders.outputs],
  mimeType: "text/markdown",
  ...(rendered.appProperties ? { appProperties: rendered.appProperties } : {}),
};

const multipartBody = [
  \`--\${boundary}\`,
  "Content-Type: application/json; charset=UTF-8",
  "",
  JSON.stringify(driveMeta),
  \`--\${boundary}\`,
  "Content-Type: text/markdown; charset=UTF-8",
  "",
  rendered.markdown,
  \`--\${boundary}--\`,
  "",
].join("\\r\\n");

const moveToProcessedRequest = buildDriveMoveRequest(
  state.targetFile.id,
  state.folders.processing,
  state.folders.processed,
);
const geminiFileDeleteRequest = buildFilesDeleteRequest(state.geminiFile.name);

return [
  {
    json: {
      config: state.config,
      folders: state.folders,
      targetFile: state.targetFile,
      geminiFile: state.geminiFile,
      startedAtMs: state.startedAtMs,
      maskedTranscript: state.maskedTranscript,
      summaryResult: state.summaryResult,
      fileName: rendered.fileName,
      appProperties: rendered.appProperties,
      multipartContentType: \`multipart/related; boundary=\${boundary}\`,
      multipartBody,
      moveToProcessedRequest,
      geminiFileDeleteRequest,
    },
  },
];`,
      { continueError: true },
    ),
  );

  nodes.push(
    makeHttpNode("Upload Markdown to Outputs", [11520, 80], {
      method: "POST",
      url: "https://www.googleapis.com/upload/drive/v3/files",
      auth: "drive",
      queryParams: [
        { name: "uploadType", value: "multipart" },
        { name: "fields", value: "id,name,webViewLink" },
      ],
      rawContentType: "={{ $json.multipartContentType }}",
      rawBody: "={{ $json.multipartBody }}",
      options: { timeout: 120000 },
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeHttpNode("Move Source to Processed", [11760, 80], {
      method: "PATCH",
      url: "={{ $('Render Unified Markdown').last().json.moveToProcessedRequest.url }}",
      auth: "drive",
      queryParams: [
        {
          name: "addParents",
          value: "={{ $('Render Unified Markdown').last().json.moveToProcessedRequest.query.addParents }}",
        },
        {
          name: "removeParents",
          value: "={{ $('Render Unified Markdown').last().json.moveToProcessedRequest.query.removeParents }}",
        },
        {
          name: "fields",
          value: "={{ $('Render Unified Markdown').last().json.moveToProcessedRequest.query.fields }}",
        },
      ],
      onError: "continueErrorOutput",
    }),
  );

  nodes.push(
    makeHttpNode("Delete Gemini File (Success)", [12000, 80], {
      method: "DELETE",
      url: "={{ $('Render Unified Markdown').last().json.geminiFileDeleteRequest.url }}",
      auth: "gemini",
      options: { timeout: 60000 },
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Build Discord Completed Payload",
      [12240, 80],
      ["discord"],
      `
const { buildDiscordCompletedPayload } = __m_discord;
${FORMAT_DISCORD_HELPER}

const renderState = safeLast("Render Unified Markdown");
const uploaded = safeLast("Upload Markdown to Outputs") || {};
const durationSeconds = Math.max(
  0,
  Math.round((Date.now() - (renderState?.startedAtMs || Date.now())) / 1000),
);

const payload = buildDiscordCompletedPayload({
  sourceFileName: renderState?.targetFile?.name || "",
  outputFileName: uploaded.name || renderState?.fileName || "",
  outputFileId: uploaded.id || "",
  outputFileUrl: uploaded.webViewLink || "",
  durationSeconds,
  maskedCounts: renderState?.maskedTranscript?.masked_counts || null,
  totalMaskedCount: renderState?.maskedTranscript?.total_masked_count,
  summaryFallback: Boolean(renderState?.summaryResult?.summary_fallback),
});

return [
  {
    json: {
      ...payload,
      discordContent: formatDiscordContent(payload),
    },
  },
];`,
    ),
  );

  nodes.push(makeDiscordNode("Discord Completed Alert", [12480, 80]));

  // --- Stage 8: Failure Isolation & Finally Cleanup Branch ---
  nodes.push(
    makeCodeNode(
      "Collect Failure Context",
      [7680, 560],
      ["ingest", "gemini-files", "transcribe", "masking"],
      `
const { buildDriveMoveRequest } = __m_ingest;
const { buildFilesDeleteRequest } = __m_gemini_files;
const { buildInteractionCancelRequest, buildInteractionDeleteRequest } = __m_transcribe;
const { maskPiiText } = __m_masking;

const claimState = safeLast("Check Duplicate & Plan Claim") || {};
const fileState = safeLast("Check Gemini File State") || safeLast("Init File Poll State") || {};
const step1Poll = safeLast("Init Step 1 Poll");
const step1Adv = safeLast("Advance Step 1 Window");
const step2Poll = safeLast("Init Step 2 Poll");
const step2Deleted = Boolean(safeLast("Step 2 Delete Interaction"));
const movedProcessed = Boolean(safeLast("Move Source to Processed")?.id);

const errInput = $input.first()?.json || {};
const rawErr =
  (typeof errInput.error?.message === "string" && errInput.error.message) ||
  (typeof errInput.message === "string" && errInput.message) ||
  "PROCESSING_ERROR";
const safeErrorCode = maskPiiText(String(rawErr).replace(/\\s+/g, " ").trim()).text.slice(0, 100) || "PROCESSING_ERROR";

const hasPostClaimProgress = Boolean(
  safeLast("Claim File to Processing")?.id ||
    safeLast("Download Audio from Drive") ||
    safeLast("Prepare Files Upload Start") ||
    fileState?.geminiFile?.name ||
    step1Poll ||
    step2Poll ||
    safeLast("Apply Privacy Masking") ||
    safeLast("Render Unified Markdown") ||
    safeLast("Upload Markdown to Outputs"),
);

let stage = "PIPELINE";
if (!hasPostClaimProgress) {
  stage = claimState.isDuplicate === true ? "MOVE_DUPLICATE" : "CLAIM_PROCESSING";
} else if (safeLast("Upload Markdown to Outputs") && !movedProcessed) {
  stage = "MOVE_PROCESSED";
} else if (safeLast("Render Unified Markdown")) {
  stage = "UPLOAD_OUTPUT";
} else if (step2Poll) {
  stage = "STEP2_SUMMARY";
} else if (safeLast("Apply Privacy Masking")) {
  stage = "STEP2_START";
} else if (step1Poll) {
  stage = "STEP1_TRANSCRIBE";
} else if (fileState?.geminiFile?.name) {
  stage = "FILES_ACTIVE_POLL";
} else if (safeLast("Prepare Files Upload Start")) {
  stage = "FILES_UPLOAD";
} else {
  stage = "DRIVE_DOWNLOAD";
}

let activeInteractionId = "";
if (step2Poll?.activeInteractionId && !step2Deleted) {
  activeInteractionId = step2Poll.activeInteractionId;
} else if (step1Poll?.activeInteractionId && !(step1Adv && step1Adv.hasMoreStep1Windows === false)) {
  const pollPass = step1Poll?.transcribeState?.passCount ?? step1Poll?.transcribeState?.collectedWindows?.length ?? 0;
  const advPass = step1Adv?.transcribeState?.passCount ?? step1Adv?.transcribeState?.collectedWindows?.length ?? 0;
  const step1Del = safeLast("Step 1 Delete Interaction");
  const isFreshWindowPoll = !step1Adv || pollPass >= advPass;
  if (isFreshWindowPoll && (!step1Del || (step1Adv && step1Adv.hasMoreStep1Windows === true))) {
    activeInteractionId = step1Poll.activeInteractionId;
  }
}

const targetFile = claimState.targetFile || {};
const folders = claimState.folders || {};
const geminiFileName = fileState?.geminiFile?.name || "";
const canMoveToFailed = Boolean(
  hasPostClaimProgress && targetFile.id && folders.processing && folders.failed && !movedProcessed,
);

const moveToFailedRequest = canMoveToFailed
  ? buildDriveMoveRequest(targetFile.id, folders.processing, folders.failed)
  : null;
const interactionCancelRequest = activeInteractionId
  ? buildInteractionCancelRequest(activeInteractionId)
  : null;
const interactionDeleteRequest = activeInteractionId
  ? buildInteractionDeleteRequest(activeInteractionId)
  : null;
const geminiFileDeleteRequest = geminiFileName ? buildFilesDeleteRequest(geminiFileName) : null;

const durationSeconds = Math.max(
  0,
  Math.round((Date.now() - (claimState.startedAtMs || Date.now())) / 1000),
);

return [
  {
    json: {
      stage,
      errorCode: safeErrorCode,
      sourceFileId: targetFile.id || "",
      sourceFileName: targetFile.name || "",
      sourceFileUrl: targetFile.webViewLink || "",
      durationSeconds,
      canMoveToFailed,
      moveToFailedRequest,
      hasActiveInteraction: Boolean(activeInteractionId),
      interactionCancelRequest,
      interactionDeleteRequest,
      hasGeminiFile: Boolean(geminiFileName),
      geminiFileDeleteRequest,
    },
  },
];`,
    ),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Can Move to Failed",
      [7920, 560],
      "={{ $('Collect Failure Context').last().json.canMoveToFailed }}",
    ),
  );

  nodes.push(
    makeHttpNode("Move Source to Failed", [8160, 440], {
      method: "PATCH",
      url: "={{ $('Collect Failure Context').last().json.moveToFailedRequest.url }}",
      auth: "drive",
      queryParams: [
        {
          name: "addParents",
          value: "={{ $('Collect Failure Context').last().json.moveToFailedRequest.query.addParents }}",
        },
        {
          name: "removeParents",
          value: "={{ $('Collect Failure Context').last().json.moveToFailedRequest.query.removeParents }}",
        },
        {
          name: "fields",
          value: "={{ $('Collect Failure Context').last().json.moveToFailedRequest.query.fields }}",
        },
      ],
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Has Active Interaction",
      [8400, 560],
      "={{ $('Collect Failure Context').last().json.hasActiveInteraction }}",
    ),
  );

  nodes.push(
    makeHttpNode("Cancel Active Interaction (Failure)", [8640, 440], {
      method: "POST",
      url: "={{ $('Collect Failure Context').last().json.interactionCancelRequest.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      options: { timeout: 30000 },
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeHttpNode("Delete Active Interaction (Failure)", [8880, 440], {
      method: "DELETE",
      url: "={{ $('Collect Failure Context').last().json.interactionDeleteRequest.url }}",
      auth: "gemini",
      headers: [{ name: "Api-Revision", value: "2026-05-20" }],
      options: { timeout: 30000 },
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeIfBooleanNode(
      "If Has Gemini File (Failure)",
      [9120, 560],
      "={{ $('Collect Failure Context').last().json.hasGeminiFile }}",
    ),
  );

  nodes.push(
    makeHttpNode("Delete Gemini File (Failure)", [9360, 440], {
      method: "DELETE",
      url: "={{ $('Collect Failure Context').last().json.geminiFileDeleteRequest.url }}",
      auth: "gemini",
      options: { timeout: 30000 },
      onError: "continueRegularOutput",
    }),
  );

  nodes.push(
    makeCodeNode(
      "Build Discord Failed Payload",
      [9600, 560],
      ["discord"],
      `
const { buildDiscordFailedPayload } = __m_discord;
${FORMAT_DISCORD_HELPER}

const ctx = safeLast("Collect Failure Context") || {};
const payload = buildDiscordFailedPayload({
  sourceFileName: ctx.sourceFileName || "",
  sourceFileId: ctx.sourceFileId || "",
  sourceFileUrl: ctx.sourceFileUrl || "",
  stage: ctx.stage || "UNKNOWN",
  errorCode: ctx.errorCode || "PROCESSING_ERROR",
  durationSeconds: ctx.durationSeconds ?? null,
  cleanupSummary: {
    geminiFileDeleted: Boolean(ctx.hasGeminiFile),
    interactionDeleted: Boolean(ctx.hasActiveInteraction),
  },
});

return [
  {
    json: {
      ...payload,
      discordContent: formatDiscordContent(payload),
    },
  },
];`,
    ),
  );

  nodes.push(makeDiscordNode("Discord Failed Alert", [9840, 560]));

  // --- Wire Connections ---
  // Stage 1
  addConnection(connections, "Schedule Trigger", "Config");
  addConnection(connections, "Manual Trigger", "Config");
  addConnection(connections, "Config", "List Root Subfolders");
  addConnection(connections, "List Root Subfolders", "Resolve State Folders");
  addConnection(connections, "Resolve State Folders", "If Missing Processing Folder");
  addConnection(connections, "If Missing Processing Folder", "Create Processing Folder", 0);
  addConnection(connections, "If Missing Processing Folder", "Merge Processing Folder", 1);
  addConnection(connections, "Create Processing Folder", "Merge Processing Folder");
  addConnection(connections, "Merge Processing Folder", "If Missing Failed Folder");
  addConnection(connections, "If Missing Failed Folder", "Create Failed Folder", 0);
  addConnection(connections, "If Missing Failed Folder", "Merge Failed Folder", 1);
  addConnection(connections, "Create Failed Folder", "Merge Failed Folder");

  // Stage 2
  addConnection(connections, "Merge Failed Folder", "List Inbox Files");
  addConnection(connections, "List Inbox Files", "Select Next Inbox Audio");
  addConnection(connections, "Select Next Inbox Audio", "If Audio Found");
  addConnection(connections, "If Audio Found", "List Outputs Files", 0);
  addConnection(connections, "If Audio Found", "If More Inbox Pages", 1);
  addConnection(connections, "If More Inbox Pages", "List Inbox Files", 0);
  addConnection(connections, "If More Inbox Pages", "No Eligible Audio", 1);
  addConnection(connections, "List Outputs Files", "Check Duplicate & Plan Claim");
  addConnection(connections, "Check Duplicate & Plan Claim", "If Duplicate");

  // Duplicate skip path
  addConnection(connections, "If Duplicate", "Move Duplicate to Processed", 0);
  addConnection(connections, "Move Duplicate to Processed", "Build Discord Duplicate Payload", 0);
  addConnection(connections, "Build Discord Duplicate Payload", "Discord Duplicate Alert");

  // Claim & Upload path
  addConnection(connections, "If Duplicate", "Claim File to Processing", 1);
  addConnection(connections, "Claim File to Processing", "Download Audio from Drive", 0);
  addConnection(connections, "Download Audio from Drive", "Prepare Files Upload Start", 0);
  addConnection(connections, "Prepare Files Upload Start", "Gemini Files Upload Start", 0);
  addConnection(connections, "Gemini Files Upload Start", "Prepare Files Upload Finalize", 0);
  addConnection(connections, "Prepare Files Upload Finalize", "Gemini Files Upload Finalize", 0);
  addConnection(connections, "Gemini Files Upload Finalize", "Init File Poll State", 0);
  addConnection(connections, "Init File Poll State", "Check Gemini File State", 0);
  addConnection(connections, "Check Gemini File State", "If Gemini File Ready", 0);
  addConnection(connections, "If Gemini File Ready", "Init Step 1 Transcription", 0);
  addConnection(connections, "If Gemini File Ready", "Wait Gemini File Active", 1);
  addConnection(connections, "Wait Gemini File Active", "Poll Gemini File State");
  addConnection(connections, "Poll Gemini File State", "Check Gemini File State", 0);

  // Step 1 Transcription loop
  addConnection(connections, "Init Step 1 Transcription", "Step 1 Start Interaction", 0);
  addConnection(connections, "Step 1 Start Interaction", "Init Step 1 Poll", 0);
  addConnection(connections, "Init Step 1 Poll", "Wait Step 1 Poll", 0);
  addConnection(connections, "Wait Step 1 Poll", "Step 1 Poll Interaction");
  addConnection(connections, "Step 1 Poll Interaction", "Evaluate Step 1 Poll", 0);
  addConnection(connections, "Evaluate Step 1 Poll", "If Step 1 Interaction Still Running", 0);
  addConnection(connections, "If Step 1 Interaction Still Running", "Wait Step 1 Poll", 0);
  addConnection(connections, "If Step 1 Interaction Still Running", "Step 1 Delete Interaction", 1);
  addConnection(connections, "Step 1 Delete Interaction", "Advance Step 1 Window");
  addConnection(connections, "Advance Step 1 Window", "If More Step 1 Windows", 0);
  addConnection(connections, "If More Step 1 Windows", "Step 1 Start Interaction", 0);
  addConnection(connections, "If More Step 1 Windows", "Find Masking Rules File", 1);

  // Privacy Masking
  addConnection(connections, "Find Masking Rules File", "Check Masking Rules Found");
  addConnection(connections, "Check Masking Rules Found", "If Masking Rules Exists");
  addConnection(connections, "If Masking Rules Exists", "Download Masking Rules", 0);
  addConnection(connections, "If Masking Rules Exists", "Apply Privacy Masking", 1);
  addConnection(connections, "Download Masking Rules", "Apply Privacy Masking");

  // Step 2 Summarization loop
  addConnection(connections, "Apply Privacy Masking", "Step 2 Start Interaction", 0);
  addConnection(connections, "Step 2 Start Interaction", "Init Step 2 Poll", 0);
  addConnection(connections, "Init Step 2 Poll", "Wait Step 2 Poll", 0);
  addConnection(connections, "Wait Step 2 Poll", "Step 2 Poll Interaction");
  addConnection(connections, "Step 2 Poll Interaction", "Evaluate Step 2 Poll", 0);
  addConnection(connections, "Evaluate Step 2 Poll", "If Step 2 Interaction Still Running", 0);
  addConnection(connections, "If Step 2 Interaction Still Running", "Wait Step 2 Poll", 0);
  addConnection(connections, "If Step 2 Interaction Still Running", "Step 2 Delete Interaction", 1);

  // Render, Upload, Move, Cleanup, Discord Completed
  addConnection(connections, "Step 2 Delete Interaction", "Render Unified Markdown");
  addConnection(connections, "Render Unified Markdown", "Upload Markdown to Outputs", 0);
  addConnection(connections, "Upload Markdown to Outputs", "Move Source to Processed", 0);
  addConnection(connections, "Move Source to Processed", "Delete Gemini File (Success)", 0);
  addConnection(connections, "Delete Gemini File (Success)", "Build Discord Completed Payload");
  addConnection(connections, "Build Discord Completed Payload", "Discord Completed Alert");

  // Error Output Wiring (claim/duplicate moves & all post-claim failure points -> Collect Failure Context)
  const guardedErrorNodes = [
    "Move Duplicate to Processed",
    "Claim File to Processing",
    "Download Audio from Drive",
    "Prepare Files Upload Start",
    "Gemini Files Upload Start",
    "Prepare Files Upload Finalize",
    "Gemini Files Upload Finalize",
    "Init File Poll State",
    "Check Gemini File State",
    "Poll Gemini File State",
    "Init Step 1 Transcription",
    "Step 1 Start Interaction",
    "Init Step 1 Poll",
    "Step 1 Poll Interaction",
    "Evaluate Step 1 Poll",
    "Advance Step 1 Window",
    "Apply Privacy Masking",
    "Step 2 Start Interaction",
    "Init Step 2 Poll",
    "Step 2 Poll Interaction",
    "Evaluate Step 2 Poll",
    "Render Unified Markdown",
    "Upload Markdown to Outputs",
    "Move Source to Processed",
  ];
  for (const nodeName of guardedErrorNodes) {
    addConnection(connections, nodeName, "Collect Failure Context", 1);
  }

  // Failure Isolation & Cleanup Path
  addConnection(connections, "Collect Failure Context", "If Can Move to Failed");
  addConnection(connections, "If Can Move to Failed", "Move Source to Failed", 0);
  addConnection(connections, "If Can Move to Failed", "If Has Active Interaction", 1);
  addConnection(connections, "Move Source to Failed", "If Has Active Interaction");
  addConnection(connections, "If Has Active Interaction", "Cancel Active Interaction (Failure)", 0);
  addConnection(connections, "If Has Active Interaction", "If Has Gemini File (Failure)", 1);
  addConnection(
    connections,
    "Cancel Active Interaction (Failure)",
    "Delete Active Interaction (Failure)",
  );
  addConnection(connections, "Delete Active Interaction (Failure)", "If Has Gemini File (Failure)");
  addConnection(connections, "If Has Gemini File (Failure)", "Delete Gemini File (Failure)", 0);
  addConnection(connections, "If Has Gemini File (Failure)", "Build Discord Failed Payload", 1);
  addConnection(connections, "Delete Gemini File (Failure)", "Build Discord Failed Payload");
  addConnection(connections, "Build Discord Failed Payload", "Discord Failed Alert");

  const rawWorkflow = {
    name: WORKFLOW_NAME,
    active: false,
    nodes,
    connections,
    settings: {
      executionOrder: "v1",
      binaryMode: "separate",
      saveDataSuccessExecution: "none",
      saveDataErrorExecution: "all",
    },
  };

  return normalizeWorkflowForGit(rawWorkflow);
}

export function writeMeetingWorkflow({ outputPath = path.join(WORKFLOWS_DIR, WORKFLOW_FILENAME) } = {}) {
  const workflow = buildMeetingWorkflow();
  const validationErrors = validateWorkflowJson(workflow, path.relative(PROJECT_ROOT, outputPath));
  if (validationErrors.length > 0) {
    throw new Error(`Generated workflow failed validation:\n${validationErrors.join("\n")}`);
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const serialized = `${JSON.stringify(workflow, null, 2)}\n`;
  fs.writeFileSync(outputPath, serialized, "utf8");
  return { workflow, outputPath };
}

export const CLI_USAGE =
  "Usage: node scripts/build-meeting-workflow.mjs [--check | --help]\n" +
  "  (no options)  Generate and write workflows/02-meeting-transcribe-summarize.json\n" +
  "  --check       Verify the on-disk workflow JSON matches generator output (read-only)\n" +
  "  --help, -h    Show this help message and exit without writing files";

export function parseCliArgs(argv = []) {
  const args = Array.isArray(argv) ? argv : [];
  if (args.length === 0) {
    return { mode: "write" };
  }
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    return { mode: "help" };
  }
  if (args.length === 1 && args[0] === "--check") {
    return { mode: "check" };
  }
  return {
    mode: "error",
    message: `Unknown or unsupported option(s): ${args.join(" ")}`,
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const cli = parseCliArgs(process.argv.slice(2));
  const targetPath = path.join(WORKFLOWS_DIR, WORKFLOW_FILENAME);

  if (cli.mode === "help") {
    console.log(CLI_USAGE);
    process.exit(0);
  }

  if (cli.mode === "error") {
    console.error(`[build-meeting-workflow] ${cli.message}\n${CLI_USAGE}`);
    process.exit(2);
  }

  if (cli.mode === "check") {
    const generated = buildMeetingWorkflow();
    if (!fs.existsSync(targetPath)) {
      console.error(`[build-meeting-workflow] Missing ${path.relative(PROJECT_ROOT, targetPath)}`);
      process.exit(1);
    }
    const existing = JSON.parse(fs.readFileSync(targetPath, "utf8"));
    if (JSON.stringify(canonicalize(generated)) !== JSON.stringify(canonicalize(existing))) {
      console.error(
        `[build-meeting-workflow] Out of sync: run "node scripts/build-meeting-workflow.mjs" to regenerate.`,
      );
      process.exit(1);
    }
    console.log(`[build-meeting-workflow] OK — ${path.relative(PROJECT_ROOT, targetPath)} is up to date.`);
  } else {
    const { workflow, outputPath } = writeMeetingWorkflow({ outputPath: targetPath });
    console.log(
      `[build-meeting-workflow] Generated ${path.relative(PROJECT_ROOT, outputPath)} (${workflow.nodes.length} nodes).`,
    );
  }
}
