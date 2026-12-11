import { DEFAULT_MEETING_CONFIG } from "./config.mjs";
import { normalizeGeminiAudioMimeType } from "./gemini-files.mjs";
import { formatTimestamp, parseTimestampToSeconds } from "./transcript-merge.mjs";

export const GEMINI_INTERACTIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
export const GEMINI_API_REVISION = "2026-05-20";
export const DEFAULT_STEP1_MAX_OUTPUT_TOKENS = 131072;
export const DEFAULT_STEP1_THINKING_LEVEL = "low";

export const STEP1_TRANSCRIBE_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    language: { type: "string" },
    estimated_duration_seconds: { type: "number" },
    reached_end: { type: "boolean" },
    last_timestamp_seconds: { type: "number" },
    segments: {
      type: "array",
      items: {
        type: "object",
        properties: {
          start: { type: "string" },
          end: { type: "string" },
          speaker: { type: "string" },
          text: { type: "string" },
        },
        required: ["start", "speaker", "text"],
      },
    },
  },
  required: ["reached_end", "segments"],
});

const TIMESTAMP_LINE_RE = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*(?:\*\*)?([^:\n*]{1,30})(?:\*\*)?\s*:\s*(.+)$/;

function normalizeNonEmptyString(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim();
}

function buildStep1Prompt({ window = null, previousSpeakers = [] } = {}) {
  const speakerHint =
    Array.isArray(previousSpeakers) && previousSpeakers.length > 0
      ? `이전 구간에서 사용된 화자 라벨(${previousSpeakers.join(", ")})을 일관되게 유지하세요.`
      : "화자는 반드시 실명·직급 대신 익명 라벨(화자 A, 화자 B, 화자 C ...)로 구분하세요.";

  if (window && typeof window.startLabel === "string" && typeof window.endLabel === "string") {
    return [
      `첨부된 회의 녹음의 ${window.startLabel}부터 ${window.endLabel} 구간만 정확하게 발화 단위로 전사하세요.`,
      "규칙:",
      "1. 각 발화의 start/end 타임스탬프는 녹음 전체 시작(00:00) 기준 절대 시각(MM:SS 또는 HH:MM:SS)으로 기록하세요.",
      `2. ${speakerHint}`,
      "3. 누락이나 요약 없이 실제 발화를 충실히 전사하고, 반복 루프나 환각을 생성하지 마세요.",
      `4. 오디오가 ${window.endLabel} 이전 또는 시점에 완전히 끝났으면 reached_end를 true로, 이후에 발화가 더 남아 있으면 false로 설정하세요.`,
      "5. 반드시 지정된 JSON 스키마로만 응답하세요.",
    ].join("\n");
  }

  return [
    "첨부된 회의 녹음을 처음부터 끝까지 발화 단위로 정확하게 전사하세요.",
    "규칙:",
    "1. 각 발화의 start/end 타임스탬프는 녹음 시작(00:00) 기준 절대 시각(MM:SS 또는 HH:MM:SS)으로 기록하세요.",
    `2. ${speakerHint}`,
    "3. 요약하거나 생략하지 말고 실제 발화를 충실히 전사하며, 녹음 전체 추정 길이(estimated_duration_seconds)를 함께 기록하세요.",
    "4. 녹음의 마지막 발화까지 모두 전사한 경우에만 reached_end를 true로, 중간에 끊겼거나 남은 구간이 있으면 false로 설정하세요.",
    "5. 반드시 지정된 JSON 스키마로만 응답하세요.",
  ].join("\n");
}

/**
 * Build Interactions API v1beta POST request for Step 1 transcription (gemini-4-hydrogen, background: true).
 */
export function buildStep1TranscribeRequest({
  fileUri,
  mimeType,
  fileName = "",
  model = DEFAULT_MEETING_CONFIG.models.transcribe,
  window = null,
  maxOutputTokens = DEFAULT_STEP1_MAX_OUTPUT_TOKENS,
  thinkingLevel = DEFAULT_STEP1_THINKING_LEVEL,
  previousSpeakers = [],
}) {
  const safeUri = normalizeNonEmptyString(fileUri);
  if (!safeUri) {
    throw new Error("fileUri is required to build a Step 1 transcribe request");
  }
  const safeMime = normalizeGeminiAudioMimeType(mimeType, fileName);
  const safeModel = normalizeNonEmptyString(model) || DEFAULT_MEETING_CONFIG.models.transcribe;

  return {
    method: "POST",
    url: GEMINI_INTERACTIONS_URL,
    headers: {
      "Content-Type": "application/json",
      "Api-Revision": GEMINI_API_REVISION,
    },
    body: {
      model: safeModel,
      background: true,
      input: [
        {
          type: "audio",
          uri: safeUri,
          mime_type: safeMime,
        },
        {
          type: "text",
          text: buildStep1Prompt({ window, previousSpeakers }),
        },
      ],
      generation_config: {
        thinking_level: thinkingLevel,
        max_output_tokens: maxOutputTokens,
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: STEP1_TRANSCRIBE_SCHEMA,
      },
    },
  };
}

function requireInteractionId(interactionId) {
  const safe = normalizeNonEmptyString(interactionId);
  if (!safe || safe.includes("/") || safe.includes("..")) {
    throw new Error(`Invalid interactionId: "${String(interactionId)}"`);
  }
  return safe;
}

/**
 * Build GET request to poll a background Interaction.
 */
export function buildInteractionGetRequest(interactionId) {
  const id = requireInteractionId(interactionId);
  return {
    method: "GET",
    url: `${GEMINI_INTERACTIONS_URL}/${encodeURIComponent(id)}`,
    headers: {
      "Api-Revision": GEMINI_API_REVISION,
    },
  };
}

/**
 * Build POST cancel request to stop a running background Interaction (e.g. on poll timeout).
 */
export function buildInteractionCancelRequest(interactionId) {
  const id = requireInteractionId(interactionId);
  return {
    method: "POST",
    url: `${GEMINI_INTERACTIONS_URL}/${encodeURIComponent(id)}/cancel`,
    headers: {
      "Api-Revision": GEMINI_API_REVISION,
    },
  };
}

/**
 * Build DELETE request to immediately erase an Interaction record from Gemini servers.
 */
export function buildInteractionDeleteRequest(interactionId) {
  const id = requireInteractionId(interactionId);
  return {
    method: "DELETE",
    url: `${GEMINI_INTERACTIONS_URL}/${encodeURIComponent(id)}`,
    headers: {
      "Api-Revision": GEMINI_API_REVISION,
    },
  };
}

/**
 * Evaluate Interactions API status and return polling / continuation / cancel+delete cleanup actions.
 */
export function evaluateInteractionStatus(interaction, { timedOut = false } = {}) {
  const id = normalizeNonEmptyString(interaction?.id);
  const status = normalizeNonEmptyString(interaction?.status).toLowerCase();
  const cancelRequest = id ? buildInteractionCancelRequest(id) : null;
  const deleteRequest = id ? buildInteractionDeleteRequest(id) : null;

  if (timedOut && (status === "in_progress" || status === "queued" || status === "")) {
    return {
      status: status || "in_progress",
      action: "CANCEL_AND_FAIL",
      terminal: true,
      needsContinuation: false,
      shouldCancel: true,
      shouldDelete: true,
      cancelRequest,
      deleteRequest,
      errorMessage: "Interaction polling timed out",
    };
  }

  if (status === "in_progress" || status === "queued") {
    return {
      status,
      action: "POLL",
      terminal: false,
      needsContinuation: false,
      shouldCancel: false,
      shouldDelete: false,
      cancelRequest: null,
      deleteRequest: null,
      errorMessage: null,
    };
  }

  if (status === "completed") {
    return {
      status,
      action: "COMPLETE",
      terminal: true,
      needsContinuation: false,
      shouldCancel: false,
      shouldDelete: true,
      cancelRequest: null,
      deleteRequest,
      errorMessage: null,
    };
  }

  if (status === "incomplete" || status === "requires_continuation") {
    return {
      status,
      action: "INCOMPLETE",
      terminal: true,
      needsContinuation: true,
      shouldCancel: false,
      shouldDelete: true,
      cancelRequest: null,
      deleteRequest,
      errorMessage: null,
    };
  }

  if (status === "cancelled") {
    return {
      status,
      action: "CANCELLED",
      terminal: true,
      needsContinuation: false,
      shouldCancel: false,
      shouldDelete: true,
      cancelRequest: null,
      deleteRequest,
      errorMessage: "Interaction was cancelled",
    };
  }

  const errorMessage =
    normalizeNonEmptyString(interaction?.error?.message) ||
    `Interaction failed with status "${status || "unknown"}"`;

  return {
    status: status || "failed",
    action: "FAIL",
    terminal: true,
    needsContinuation: false,
    shouldCancel: false,
    shouldDelete: true,
    cancelRequest: null,
    deleteRequest,
    errorMessage,
  };
}

/**
 * Extract model text strictly from REST steps[] where step.type === "model_output",
 * concatenating all type === "text" parts in order (independent of SDK-only output_text).
 */
export function extractInteractionModelText(interaction) {
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const chunks = [];

  for (const step of steps) {
    if (!step || step.type !== "model_output") {
      continue;
    }
    const content = Array.isArray(step.content) ? step.content : [];
    for (const part of content) {
      if (part && part.type === "text" && typeof part.text === "string") {
        chunks.push(part.text);
      }
    }
  }

  return chunks.join("");
}

function stripJsonCodeFence(text) {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function buildFallbackSegmentsFromRawText(rawText, fallbackStartSeconds = 0) {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { segments: [], fallbackKind: "EMPTY" };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsedLines = [];
  for (const line of lines) {
    const match = TIMESTAMP_LINE_RE.exec(line);
    if (!match) {
      continue;
    }
    const startSeconds = parseTimestampToSeconds(match[1]);
    if (startSeconds === null) {
      continue;
    }
    parsedLines.push({
      startSeconds,
      start: formatTimestamp(startSeconds),
      speaker: match[2].trim(),
      text: match[3].trim(),
    });
  }

  if (parsedLines.length > 0) {
    return { segments: parsedLines, fallbackKind: "TIMESTAMPED_LINES" };
  }

  return {
    segments: [
      {
        startSeconds: fallbackStartSeconds,
        start: formatTimestamp(fallbackStartSeconds),
        speaker: "화자 A",
        text: trimmed,
      },
    ],
    fallbackKind: "RAW_TEXT",
  };
}

/**
 * Parse Step 1 Structured JSON response from an Interaction REST payload.
 * On broken JSON or schema mismatch, returns a structured error with safe fallback preserving raw text.
 */
export function parseStep1TranscriptResponse(interaction, { fallbackStartSeconds = 0 } = {}) {
  const rawText = extractInteractionModelText(interaction);
  const status = normalizeNonEmptyString(interaction?.status).toLowerCase();

  if (!rawText.trim()) {
    return {
      ok: false,
      fallback: true,
      fallbackKind: "EMPTY",
      parseError: "EMPTY_MODEL_OUTPUT",
      reachedEnd: false,
      estimatedDurationSeconds: null,
      lastTimestampSeconds: fallbackStartSeconds,
      language: null,
      segments: [],
      rawText: "",
    };
  }

  const candidateJson = stripJsonCodeFence(rawText);
  let parsed;
  try {
    parsed = JSON.parse(candidateJson);
  } catch (err) {
    const { segments: fallbackSegments, fallbackKind } = buildFallbackSegmentsFromRawText(
      rawText,
      fallbackStartSeconds,
    );
    const lastTs =
      fallbackSegments.length > 0
        ? fallbackSegments[fallbackSegments.length - 1].startSeconds
        : fallbackStartSeconds;
    return {
      ok: false,
      fallback: true,
      fallbackKind,
      parseError: `INVALID_JSON: ${err.message}`,
      reachedEnd: false,
      estimatedDurationSeconds: null,
      lastTimestampSeconds: lastTs,
      language: null,
      segments: fallbackSegments,
      rawText,
    };
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.segments)) {
    const { segments: fallbackSegments, fallbackKind } = buildFallbackSegmentsFromRawText(
      rawText,
      fallbackStartSeconds,
    );
    const lastTs =
      fallbackSegments.length > 0
        ? fallbackSegments[fallbackSegments.length - 1].startSeconds
        : fallbackStartSeconds;
    return {
      ok: false,
      fallback: true,
      fallbackKind,
      parseError: "INVALID_SCHEMA: segments array is required",
      reachedEnd: false,
      estimatedDurationSeconds: null,
      lastTimestampSeconds: lastTs,
      language: null,
      segments: fallbackSegments,
      rawText,
    };
  }

  let runningSeconds = fallbackStartSeconds;
  const segments = [];
  for (const item of parsed.segments) {
    const text = typeof item?.text === "string" ? item.text.trim() : "";
    if (!text) {
      continue;
    }
    const parsedStart =
      parseTimestampToSeconds(item?.startSeconds) ?? parseTimestampToSeconds(item?.start);
    const startSeconds = parsedStart !== null ? parsedStart : runningSeconds;
    runningSeconds = startSeconds;

    const parsedEnd =
      parseTimestampToSeconds(item?.endSeconds) ?? parseTimestampToSeconds(item?.end);

    segments.push({
      startSeconds,
      start: formatTimestamp(startSeconds),
      ...(parsedEnd !== null ? { endSeconds: parsedEnd, end: formatTimestamp(parsedEnd) } : {}),
      speaker: normalizeNonEmptyString(item?.speaker) || "화자 A",
      text,
    });
  }

  const explicitLastTs =
    typeof parsed.last_timestamp_seconds === "number" &&
    Number.isFinite(parsed.last_timestamp_seconds) &&
    parsed.last_timestamp_seconds >= 0
      ? parsed.last_timestamp_seconds
      : null;
  const lastTimestampSeconds =
    explicitLastTs ??
    (segments.length > 0 ? segments[segments.length - 1].startSeconds : fallbackStartSeconds);

  const estimatedDurationSeconds =
    typeof parsed.estimated_duration_seconds === "number" &&
    Number.isFinite(parsed.estimated_duration_seconds) &&
    parsed.estimated_duration_seconds >= 0
      ? parsed.estimated_duration_seconds
      : null;

  const reachedEnd =
    status === "incomplete"
      ? false
      : typeof parsed.reached_end === "boolean"
        ? parsed.reached_end
        : status === "completed";

  return {
    ok: true,
    fallback: false,
    fallbackKind: null,
    parseError: null,
    reachedEnd,
    estimatedDurationSeconds,
    lastTimestampSeconds,
    language: normalizeNonEmptyString(parsed.language) || null,
    segments,
    rawText,
  };
}
