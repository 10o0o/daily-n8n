import path from "node:path";

export const GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
export const GEMINI_FILES_UPLOAD_URL =
  "https://generativelanguage.googleapis.com/upload/v1beta/files";

const SAFE_GEMINI_FILE_NAME_RE = /^files\/[A-Za-z0-9._-]+$/;

const MIME_ALIASES = Object.freeze({
  "audio/x-m4a": "audio/m4a",
  "audio/mp4": "audio/m4a",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-flac": "audio/flac",
  "audio/x-aac": "audio/aac",
  "video/webm": "audio/webm",
});

const EXT_TO_MIME = Object.freeze({
  ".mp3": "audio/mpeg",
  ".m4a": "audio/m4a",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
});

function normalizeNonEmptyString(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim();
}

/**
 * Validate Gemini Files API resource name (e.g. "files/abc123") and block path traversal.
 */
export function validateGeminiFileName(fileName) {
  const safe = normalizeNonEmptyString(fileName);
  if (!safe || safe.includes("..") || !SAFE_GEMINI_FILE_NAME_RE.test(safe)) {
    throw new Error(`Invalid Gemini fileName: "${String(fileName)}"`);
  }
  return safe;
}

/**
 * Normalize Drive/client MIME types into Gemini-supported audio MIME types.
 */
export function normalizeGeminiAudioMimeType(mimeType, fileName = "") {
  const rawMime = normalizeNonEmptyString(mimeType).toLowerCase().split(";")[0].trim();
  if (rawMime && rawMime !== "application/octet-stream") {
    return MIME_ALIASES[rawMime] ?? rawMime;
  }
  const ext = path.extname(normalizeNonEmptyString(fileName)).toLowerCase();
  if (ext && EXT_TO_MIME[ext]) {
    return EXT_TO_MIME[ext];
  }
  return rawMime || "audio/mpeg";
}

/**
 * Step 1 of Gemini Files API Resumable Upload: initiate upload session.
 */
export function buildFilesUploadStartRequest({ displayName = "meeting-audio", mimeType, numBytes }) {
  const safeMime = normalizeGeminiAudioMimeType(mimeType, displayName);
  if (!safeMime || !safeMime.startsWith("audio/")) {
    throw new Error(`Valid audio mimeType is required (received: "${String(mimeType)}")`);
  }
  const size = Number(numBytes);
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`numBytes must be a positive integer (received: "${String(numBytes)}")`);
  }
  const safeDisplayName = normalizeNonEmptyString(displayName) || "meeting-audio";

  return {
    method: "POST",
    url: GEMINI_FILES_UPLOAD_URL,
    headers: {
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(size),
      "X-Goog-Upload-Header-Content-Type": safeMime,
      "Content-Type": "application/json",
    },
    body: {
      file: {
        display_name: safeDisplayName,
      },
    },
  };
}

/**
 * Extract the resumable upload session URL from response headers (Headers, plain object, or entries).
 */
export function extractResumableUploadUrl(headers) {
  if (!headers) {
    return null;
  }
  let value = null;
  if (typeof headers.get === "function") {
    value = headers.get("x-goog-upload-url");
  } else if (Array.isArray(headers)) {
    const found = headers.find(
      (entry) => Array.isArray(entry) && String(entry[0]).toLowerCase() === "x-goog-upload-url",
    );
    value = found ? found[1] : null;
  } else if (typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === "x-goog-upload-url") {
        value = Array.isArray(v) ? v[0] : v;
        break;
      }
    }
  }

  const trimmed = normalizeNonEmptyString(value);
  if (!trimmed || !trimmed.startsWith("https://")) {
    return null;
  }
  return trimmed;
}

/**
 * Step 2 of Gemini Files API Resumable Upload: upload binary payload and finalize.
 */
export function buildFilesUploadFinalizeRequest({ uploadUrl, numBytes, mimeType = "" }) {
  const safeUrl = normalizeNonEmptyString(uploadUrl);
  if (!safeUrl || !safeUrl.startsWith("https://")) {
    throw new Error("uploadUrl must be a valid https:// URL");
  }
  const size = Number(numBytes);
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`numBytes must be a positive integer (received: "${String(numBytes)}")`);
  }

  const headers = {
    "Content-Length": String(size),
    "X-Goog-Upload-Offset": "0",
    "X-Goog-Upload-Command": "upload, finalize",
  };
  const safeMime = normalizeNonEmptyString(mimeType);
  if (safeMime) {
    headers["Content-Type"] = safeMime;
  }

  return {
    method: "PUT",
    url: safeUrl,
    headers,
  };
}

/**
 * Parse uploaded file metadata returned by the finalize or get file endpoint.
 */
export function parseUploadedFileMetadata(payload) {
  const file = payload?.file && typeof payload.file === "object" ? payload.file : payload;
  const name = validateGeminiFileName(file?.name);
  const uri = normalizeNonEmptyString(file?.uri);
  if (!uri) {
    throw new Error("Gemini file metadata is missing uri");
  }
  const sizeBytes = file?.sizeBytes !== undefined ? Number(file.sizeBytes) : null;

  return {
    name,
    uri,
    mimeType: normalizeNonEmptyString(file?.mimeType) || null,
    state: normalizeNonEmptyString(file?.state).toUpperCase() || "PROCESSING",
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : null,
  };
}

/**
 * Build GET request to poll Gemini Files API processing state.
 */
export function buildFilesGetRequest(fileName) {
  const safeName = validateGeminiFileName(fileName);
  return {
    method: "GET",
    url: `${GEMINI_API_BASE_URL}/${safeName}`,
  };
}

/**
 * Evaluate Gemini Files API processing state (ACTIVE / PROCESSING / FAILED).
 */
export function evaluateFileState(payload) {
  const file = payload?.file && typeof payload.file === "object" ? payload.file : payload;
  const rawState = normalizeNonEmptyString(file?.state).toUpperCase();

  if (rawState === "ACTIVE") {
    return {
      state: "ACTIVE",
      action: "READY",
      ready: true,
      failed: false,
      pollAgain: false,
      errorMessage: null,
    };
  }

  if (rawState === "PROCESSING" || rawState === "STATE_UNSPECIFIED" || rawState === "") {
    return {
      state: rawState || "PROCESSING",
      action: "POLL",
      ready: false,
      failed: false,
      pollAgain: true,
      errorMessage: null,
    };
  }

  const detail =
    normalizeNonEmptyString(file?.error?.message) ||
    normalizeNonEmptyString(payload?.error?.message) ||
    `Gemini file processing failed (state: ${rawState})`;

  return {
    state: rawState,
    action: "FAIL",
    ready: false,
    failed: true,
    pollAgain: false,
    errorMessage: detail,
  };
}

/**
 * Build immediate DELETE request for Gemini Files API cleanup.
 */
export function buildFilesDeleteRequest(fileName) {
  const safeName = validateGeminiFileName(fileName);
  return {
    method: "DELETE",
    url: `${GEMINI_API_BASE_URL}/${safeName}`,
  };
}
