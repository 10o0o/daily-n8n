import path from "node:path";
import { DEFAULT_MEETING_CONFIG, escapeDriveQueryValue } from "./config.mjs";

const DRIVE_FILES_API_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

export const SUPPORTED_AUDIO_EXTENSIONS = Object.freeze([
  ".mp3",
  ".m4a",
  ".wav",
  ".ogg",
  ".flac",
  ".aac",
  ".webm",
]);

const SUPPORTED_EXT_SET = new Set(SUPPORTED_AUDIO_EXTENSIONS);

function normalizeString(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim();
}

/**
 * Check whether a Drive file entry is a supported non-trashed audio file.
 */
export function isSupportedAudioFile(file) {
  if (!file || typeof file !== "object") {
    return false;
  }
  if (file.trashed === true) {
    return false;
  }
  const mime = normalizeString(file.mimeType).toLowerCase();
  if (mime === DRIVE_FOLDER_MIME) {
    return false;
  }
  if (mime.startsWith("audio/")) {
    return true;
  }
  const name = normalizeString(file.name);
  if (!name) {
    return false;
  }
  const ext = path.extname(name).toLowerCase();
  return SUPPORTED_EXT_SET.has(ext);
}

/**
 * Check whether a file's modifiedTime is at least cooldownSeconds old relative to nowMs.
 */
export function isPastCooldown(file, options = {}) {
  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  const cooldownSeconds =
    typeof options.cooldownSeconds === "number" && Number.isFinite(options.cooldownSeconds) && options.cooldownSeconds >= 0
      ? options.cooldownSeconds
      : DEFAULT_MEETING_CONFIG.cooldownSeconds;

  const modifiedRaw = normalizeString(file?.modifiedTime);
  if (!modifiedRaw) {
    return false;
  }
  const modifiedMs = Date.parse(modifiedRaw);
  if (!Number.isFinite(modifiedMs)) {
    return false;
  }
  const ageMs = nowMs - modifiedMs;
  return ageMs >= cooldownSeconds * 1000;
}

/**
 * Filter inbox Drive files and pick the single oldest eligible audio file (modifiedTime ASC).
 */
export function selectNextInboxAudioFile(files, options = {}) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      selected: null,
      eligibleCount: 0,
      skippedUnsupported: 0,
      skippedCooldown: 0,
    };
  }

  const eligible = [];
  let skippedUnsupported = 0;
  let skippedCooldown = 0;

  for (const file of files) {
    if (!isSupportedAudioFile(file)) {
      skippedUnsupported += 1;
      continue;
    }
    if (!isPastCooldown(file, options)) {
      skippedCooldown += 1;
      continue;
    }
    eligible.push(file);
  }

  eligible.sort((a, b) => {
    const diff = Date.parse(a.modifiedTime) - Date.parse(b.modifiedTime);
    if (diff !== 0) {
      return diff;
    }
    return normalizeString(a.id).localeCompare(normalizeString(b.id));
  });

  return {
    selected: eligible[0] ?? null,
    eligibleCount: eligible.length,
    skippedUnsupported,
    skippedCooldown,
  };
}

/**
 * Build Google Drive v3 PATCH request parameters to move a file between state folders.
 */
export function buildDriveMoveRequest(fileId, fromFolderId, toFolderId) {
  const safeFileId = normalizeString(fileId);
  const safeFrom = normalizeString(fromFolderId);
  const safeTo = normalizeString(toFolderId);

  if (!safeFileId) {
    throw new Error("fileId is required to build a Drive move request");
  }
  if (!safeFrom) {
    throw new Error("fromFolderId is required to build a Drive move request");
  }
  if (!safeTo) {
    throw new Error("toFolderId is required to build a Drive move request");
  }

  return {
    method: "PATCH",
    url: `${DRIVE_FILES_API_URL}/${encodeURIComponent(safeFileId)}`,
    query: {
      addParents: safeTo,
      removeParents: safeFrom,
      fields: "id,name,parents,webViewLink",
    },
  };
}

/**
 * Build Google Drive v3 files.list request parameters for inbox audio discovery.
 */
export function buildDriveListInboxRequest(inboxFolderId, pageSize = 50) {
  const safeInbox = normalizeString(inboxFolderId);
  if (!safeInbox) {
    throw new Error("inboxFolderId is required");
  }
  return {
    method: "GET",
    url: DRIVE_FILES_API_URL,
    query: {
      q: `'${escapeDriveQueryValue(safeInbox)}' in parents and trashed = false`,
      fields: "files(id,name,mimeType,size,modifiedTime,md5Checksum,webViewLink,trashed)",
      orderBy: "modifiedTime asc",
      pageSize,
    },
  };
}

/**
 * Build Google Drive v3 files.list request parameters for outputs duplicate check.
 */
export function buildDriveListOutputsRequest(outputsFolderId, pageSize = 200) {
  const safeOutputs = normalizeString(outputsFolderId);
  if (!safeOutputs) {
    throw new Error("outputsFolderId is required");
  }
  return {
    method: "GET",
    url: DRIVE_FILES_API_URL,
    query: {
      q: `'${escapeDriveQueryValue(safeOutputs)}' in parents and trashed = false`,
      fields: "files(id,name,webViewLink,appProperties)",
      pageSize,
    },
  };
}

/**
 * Compare target inbox file against existing outputs/ files using appProperties
 * (sourceMd5 primary, sourceFileId fallback) and return SKIP_DUPLICATE or CLAIM_NEW
 * together with the corresponding Drive move request parameters.
 */
export function evaluateDuplicateAndClaim(targetFile, outputFiles, folders) {
  const targetId = normalizeString(targetFile?.id);
  if (!targetId) {
    throw new Error("targetFile.id is required");
  }
  const targetMd5 = normalizeString(targetFile?.md5Checksum).toLowerCase();
  const outputs = Array.isArray(outputFiles) ? outputFiles : [];

  let matchedOutput = null;
  let reason = "NEW_FILE";

  if (targetMd5) {
    matchedOutput =
      outputs.find(
        (item) => normalizeString(item?.appProperties?.sourceMd5).toLowerCase() === targetMd5,
      ) ?? null;
    if (matchedOutput) {
      reason = "MATCHED_MD5";
    }
  }

  if (!matchedOutput) {
    matchedOutput =
      outputs.find((item) => normalizeString(item?.appProperties?.sourceFileId) === targetId) ??
      null;
    if (matchedOutput) {
      reason = "MATCHED_FILE_ID";
    }
  }

  if (matchedOutput) {
    return {
      decision: "SKIP_DUPLICATE",
      reason,
      matchedOutput,
      moveRequest: buildDriveMoveRequest(targetId, folders?.inbox, folders?.processed),
    };
  }

  return {
    decision: "CLAIM_NEW",
    reason,
    matchedOutput: null,
    moveRequest: buildDriveMoveRequest(targetId, folders?.inbox, folders?.processing),
  };
}
