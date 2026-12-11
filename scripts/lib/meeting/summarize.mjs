import { DEFAULT_MEETING_CONFIG } from "./config.mjs";
import {
  GEMINI_API_REVISION,
  GEMINI_INTERACTIONS_URL,
  extractInteractionModelText,
} from "./transcribe.mjs";

export const DEFAULT_STEP2_THINKING_LEVEL = "medium";
export const DEFAULT_STEP2_MAX_OUTPUT_TOKENS = 16384;
export const SUMMARY_FALLBACK_WARNING =
  "요약 자동 생성 실패 — 마스킹된 원문 전사록만 보존됨";

export const STEP2_SUMMARY_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    title: { type: "string" },
    executive_summary: { type: "string" },
    agenda_items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          topic: { type: "string" },
          summary: { type: "string" },
          key_points: {
            type: "array",
            items: { type: "string" },
          },
        },
        required: ["topic", "summary"],
      },
    },
    decisions: {
      type: "array",
      items: { type: "string" },
    },
    action_items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          owner_speaker: { type: "string" },
          task: { type: "string" },
          due_date: { type: "string" },
          priority: { type: "string" },
        },
        required: ["owner_speaker", "task", "due_date", "priority"],
      },
    },
    open_issues: {
      type: "array",
      items: { type: "string" },
    },
    keywords: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: [
    "title",
    "executive_summary",
    "agenda_items",
    "decisions",
    "action_items",
    "open_issues",
    "keywords",
  ],
});

function normalizeNonEmptyString(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim();
}

function formatMaskedSegmentsToText(segments) {
  if (!Array.isArray(segments) || segments.length === 0) {
    return "";
  }
  return segments
    .filter((seg) => seg && typeof seg.text === "string" && seg.text.trim())
    .map((seg) => {
      const ts = seg.start ? `[${seg.start}] ` : "";
      const speaker = normalizeNonEmptyString(seg.speaker) || "화자 A";
      return `${ts}${speaker}: ${seg.text.trim()}`;
    })
    .join("\n");
}

function buildStep2Prompt({ transcriptText, sourceFileName = "" }) {
  const fileHint = sourceFileName ? `원본 파일명(참고): ${sourceFileName}\n` : "";
  return [
    "아래는 익명화 및 개인정보 마스킹이 완료된 회의 전체 전사록입니다.",
    "전사록의 내용만 근거로 한국어 구조화 회의록을 작성하고, 반드시 지정된 JSON 스키마로만 응답하세요.",
    "규칙:",
    "1. 화자 라벨(화자 A, 화자 B 등)과 마스킹 토큰([PHONE], [EMAIL], [ID_NUM], [ACCOUNT], [SECRET], [IP] 등)을 임의로 추측하거나 복원하지 마세요.",
    "2. 전사록에 없는 사실·수치·일정을 지어내지 말고, 불명확한 기한은 '미정'으로 기록하세요.",
    "3. action_items의 priority는 '높음', '보통', '낮음' 중 하나로 표기하고 owner_speaker는 익명 화자 라벨 또는 '미지정'으로 표기하세요.",
    "4. keywords는 회의 핵심 주제를 대표하는 3~8개의 짧은 명사구로 정리하세요.",
    fileHint,
    "=== 마스킹된 전사록 ===",
    transcriptText,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Build Interactions API v1beta POST request for Step 2 summarization (gemini-4-neon, background: true).
 * Strictly accepts masked transcript text only and guarantees no audio file_uri is ever attached.
 */
export function buildStep2SummaryRequest({
  maskedText = "",
  segments = null,
  maskingApplied = true,
  model = DEFAULT_MEETING_CONFIG.models.summary,
  thinkingLevel = DEFAULT_STEP2_THINKING_LEVEL,
  maxOutputTokens = DEFAULT_STEP2_MAX_OUTPUT_TOKENS,
  sourceFileName = "",
} = {}) {
  if (maskingApplied !== true) {
    throw new Error("Step 2 summary request requires masked transcript input (maskingApplied: true)");
  }

  const resolvedText =
    normalizeNonEmptyString(maskedText) || formatMaskedSegmentsToText(segments);
  if (!resolvedText) {
    throw new Error("Masked transcript text is empty");
  }

  const safeModel = normalizeNonEmptyString(model) || DEFAULT_MEETING_CONFIG.models.summary;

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
          type: "text",
          text: buildStep2Prompt({
            transcriptText: resolvedText,
            sourceFileName: normalizeNonEmptyString(sourceFileName),
          }),
        },
      ],
      generation_config: {
        thinking_level: thinkingLevel,
        max_output_tokens: maxOutputTokens,
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: STEP2_SUMMARY_SCHEMA,
      },
    },
  };
}

function stripJsonCodeFence(text) {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function normalizeStringArray(items) {
  if (!Array.isArray(items)) {
    return null;
  }
  return items
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

function normalizeAgendaItems(items) {
  if (!Array.isArray(items)) {
    return null;
  }
  const result = [];
  for (const item of items) {
    if (typeof item === "string") {
      const text = item.trim();
      if (text) {
        result.push({ topic: text, summary: "", key_points: [] });
      }
      continue;
    }
    if (!item || typeof item !== "object") {
      return null;
    }
    const topic = normalizeNonEmptyString(item.topic);
    const summary = normalizeNonEmptyString(item.summary);
    if (!topic && !summary) {
      continue;
    }
    const keyPoints = Array.isArray(item.key_points)
      ? item.key_points.map((kp) => (typeof kp === "string" ? kp.trim() : "")).filter(Boolean)
      : [];
    result.push({
      topic: topic || "주요 안건",
      summary,
      key_points: keyPoints,
    });
  }
  return result;
}

function normalizeActionItems(items) {
  if (!Array.isArray(items)) {
    return null;
  }
  const result = [];
  for (const item of items) {
    if (!item || typeof item !== "object") {
      return null;
    }
    const task = normalizeNonEmptyString(item.task);
    if (!task) {
      continue;
    }
    result.push({
      owner_speaker: normalizeNonEmptyString(item.owner_speaker) || "미지정",
      task,
      due_date: normalizeNonEmptyString(item.due_date) || "미정",
      priority: normalizeNonEmptyString(item.priority) || "보통",
    });
  }
  return result;
}

/**
 * Validate and normalize a parsed Step 2 summary JSON object.
 */
export function validateSummaryPayload(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { ok: false, error: "INVALID_SCHEMA: summary payload must be an object", summary: null };
  }

  const title = normalizeNonEmptyString(candidate.title);
  const executiveSummary = normalizeNonEmptyString(candidate.executive_summary);
  if (!title) {
    return { ok: false, error: "INVALID_SCHEMA: title is required", summary: null };
  }
  if (!executiveSummary) {
    return { ok: false, error: "INVALID_SCHEMA: executive_summary is required", summary: null };
  }

  const agendaItems = normalizeAgendaItems(candidate.agenda_items);
  const decisions = normalizeStringArray(candidate.decisions);
  const actionItems = normalizeActionItems(candidate.action_items);
  const openIssues = normalizeStringArray(candidate.open_issues);
  const keywords = normalizeStringArray(candidate.keywords);

  if (
    agendaItems === null ||
    decisions === null ||
    actionItems === null ||
    openIssues === null ||
    keywords === null
  ) {
    return {
      ok: false,
      error:
        "INVALID_SCHEMA: agenda_items, decisions, action_items, open_issues, and keywords must be arrays",
      summary: null,
    };
  }

  return {
    ok: true,
    error: null,
    summary: {
      title,
      executive_summary: executiveSummary,
      agenda_items: agendaItems,
      decisions,
      action_items: actionItems,
      open_issues: openIssues,
      keywords,
    },
  };
}

function buildFallbackSummaryResult(parseError, fallbackTitle = "") {
  const safeTitle = normalizeNonEmptyString(fallbackTitle) || "회의록 (요약 생성 실패)";
  return {
    ok: false,
    summary_fallback: true,
    parseError,
    warningMessage: SUMMARY_FALLBACK_WARNING,
    summary: {
      title: safeTitle,
      executive_summary: "",
      agenda_items: [],
      decisions: [],
      action_items: [],
      open_issues: [],
      keywords: [],
    },
  };
}

/**
 * Extract, parse, and validate Step 2 Structured JSON response from an Interaction REST payload.
 * Returns a safe fallback structure (summary_fallback: true) on any parse/schema failure so the
 * masked transcript is preserved without data loss.
 */
export function parseStep2SummaryResponse(interaction, { fallbackTitle = "" } = {}) {
  const rawText = extractInteractionModelText(interaction);
  if (!rawText.trim()) {
    return buildFallbackSummaryResult("EMPTY_MODEL_OUTPUT", fallbackTitle);
  }

  const candidateJson = stripJsonCodeFence(rawText);
  let parsed;
  try {
    parsed = JSON.parse(candidateJson);
  } catch (err) {
    return buildFallbackSummaryResult(`INVALID_JSON: ${err.message}`, fallbackTitle);
  }

  const validated = validateSummaryPayload(parsed);
  if (!validated.ok) {
    return buildFallbackSummaryResult(validated.error, fallbackTitle);
  }

  return {
    ok: true,
    summary_fallback: false,
    parseError: null,
    warningMessage: null,
    summary: validated.summary,
  };
}
