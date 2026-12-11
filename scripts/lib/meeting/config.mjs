const DRIVE_FILES_API_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

export const MEETING_FOLDER_NAMES = Object.freeze([
  "inbox",
  "processing",
  "outputs",
  "processed",
  "failed",
]);

export const DEFAULT_MEETING_CONFIG = Object.freeze({
  folders: Object.freeze({
    root: "1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS",
    inbox: "1GU1T9gTxUcKlZD5ICYkr8egzStJokmYC",
    processing: "",
    outputs: "1S-MXxMir-nVmF4WDQQz9EcSwYko7v6PL",
    processed: "1FqlwhCZsxdvVFO0XK2dff0f6JILUamSg",
    failed: "",
  }),
  models: Object.freeze({
    transcribe: "gemini-4-hydrogen",
    summary: "gemini-4-neon",
  }),
  cooldownSeconds: 60,
  chunking: Object.freeze({
    thresholdMinutes: 30,
    windowMinutes: 25,
    overlapSeconds: 30,
    maxWindows: 24,
  }),
  maskingRulesFilename: "masking-rules.json",
  pipelineVersion: "1.0.0",
});

function readEnvString(env, key, fallback) {
  const raw = env?.[key];
  if (typeof raw !== "string") {
    return fallback;
  }
  const trimmed = raw.trim();
  return trimmed ? trimmed : fallback;
}

function readEnvNonNegativeNumber(env, key, fallback) {
  const raw = env?.[key];
  if (raw === undefined || raw === null || raw === "") {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

function readEnvPositiveNumber(env, key, fallback) {
  const parsed = readEnvNonNegativeNumber(env, key, fallback);
  return parsed > 0 ? parsed : fallback;
}

/**
 * Resolve meeting pipeline configuration from defaults and MEETING_* environment overrides.
 */
export function resolveMeetingConfig(env = {}) {
  const source = env && typeof env === "object" ? env : {};
  return {
    folders: {
      root: readEnvString(source, "MEETING_ROOT_FOLDER_ID", DEFAULT_MEETING_CONFIG.folders.root),
      inbox: readEnvString(source, "MEETING_INBOX_FOLDER_ID", DEFAULT_MEETING_CONFIG.folders.inbox),
      processing: readEnvString(
        source,
        "MEETING_PROCESSING_FOLDER_ID",
        DEFAULT_MEETING_CONFIG.folders.processing,
      ),
      outputs: readEnvString(
        source,
        "MEETING_OUTPUTS_FOLDER_ID",
        DEFAULT_MEETING_CONFIG.folders.outputs,
      ),
      processed: readEnvString(
        source,
        "MEETING_PROCESSED_FOLDER_ID",
        DEFAULT_MEETING_CONFIG.folders.processed,
      ),
      failed: readEnvString(
        source,
        "MEETING_FAILED_FOLDER_ID",
        DEFAULT_MEETING_CONFIG.folders.failed,
      ),
    },
    models: {
      transcribe: readEnvString(
        source,
        "MEETING_TRANSCRIBE_MODEL",
        DEFAULT_MEETING_CONFIG.models.transcribe,
      ),
      summary: readEnvString(
        source,
        "MEETING_SUMMARY_MODEL",
        DEFAULT_MEETING_CONFIG.models.summary,
      ),
    },
    cooldownSeconds: readEnvNonNegativeNumber(
      source,
      "MEETING_COOLDOWN_SECONDS",
      DEFAULT_MEETING_CONFIG.cooldownSeconds,
    ),
    chunking: {
      thresholdMinutes: readEnvPositiveNumber(
        source,
        "MEETING_CHUNK_THRESHOLD_MINUTES",
        DEFAULT_MEETING_CONFIG.chunking.thresholdMinutes,
      ),
      windowMinutes: readEnvPositiveNumber(
        source,
        "MEETING_CHUNK_WINDOW_MINUTES",
        DEFAULT_MEETING_CONFIG.chunking.windowMinutes,
      ),
      overlapSeconds: readEnvNonNegativeNumber(
        source,
        "MEETING_CHUNK_OVERLAP_SECONDS",
        DEFAULT_MEETING_CONFIG.chunking.overlapSeconds,
      ),
      maxWindows: readEnvPositiveNumber(
        source,
        "MEETING_MAX_WINDOWS",
        DEFAULT_MEETING_CONFIG.chunking.maxWindows,
      ),
    },
    maskingRulesFilename: readEnvString(
      source,
      "MEETING_MASKING_RULES_FILENAME",
      DEFAULT_MEETING_CONFIG.maskingRulesFilename,
    ),
    pipelineVersion: DEFAULT_MEETING_CONFIG.pipelineVersion,
  };
}

export function escapeDriveQueryValue(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * Build Google Drive v3 request parameters to find a named subfolder under rootFolderId.
 */
export function buildDriveSubfolderLookupRequest(rootFolderId, folderName) {
  if (typeof rootFolderId !== "string" || !rootFolderId.trim()) {
    throw new Error("rootFolderId is required");
  }
  if (typeof folderName !== "string" || !folderName.trim()) {
    throw new Error("folderName is required");
  }
  const safeRoot = escapeDriveQueryValue(rootFolderId.trim());
  const safeName = escapeDriveQueryValue(folderName.trim());
  return {
    method: "GET",
    url: DRIVE_FILES_API_URL,
    query: {
      q: `'${safeRoot}' in parents and name = '${safeName}' and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`,
      fields: "files(id,name)",
      pageSize: 5,
    },
  };
}

/**
 * Build Google Drive v3 request parameters to create a subfolder under rootFolderId.
 */
export function buildDriveCreateFolderRequest(rootFolderId, folderName) {
  if (typeof rootFolderId !== "string" || !rootFolderId.trim()) {
    throw new Error("rootFolderId is required");
  }
  if (typeof folderName !== "string" || !folderName.trim()) {
    throw new Error("folderName is required");
  }
  return {
    method: "POST",
    url: DRIVE_FILES_API_URL,
    query: {
      fields: "id,name",
    },
    body: {
      name: folderName.trim(),
      mimeType: DRIVE_FOLDER_MIME,
      parents: [rootFolderId.trim()],
    },
  };
}
