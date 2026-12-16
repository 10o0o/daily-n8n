import { maskPiiText } from "./masking.mjs";

const COLOR_SUCCESS = 0x2ecc71;
const COLOR_WARNING = 0xf39c12;
const COLOR_ERROR = 0xe74c3c;

const MAX_SHORT_TEXT = 120;

export function buildDriveFileUrl(fileId) {
  if (typeof fileId !== "string" || !fileId.trim()) {
    return "";
  }
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId.trim())}/view`;
}

function sanitizeShortMeta(value, fallback = "-") {
  if (typeof value !== "string" || !value.trim()) {
    return fallback;
  }
  const singleLine = value.replace(/\s+/g, " ").trim();
  const { text } = maskPiiText(singleLine);
  return text.length > MAX_SHORT_TEXT ? `${text.slice(0, MAX_SHORT_TEXT)}...` : text;
}

function formatDurationKorean(durationSeconds) {
  const num = Number(durationSeconds);
  if (!Number.isFinite(num) || num < 0) {
    return "-";
  }
  const totalSec = Math.round(num);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}시간 ${minutes}분 ${seconds}초`;
  }
  if (minutes > 0) {
    return `${minutes}분 ${seconds}초`;
  }
  return `${seconds}초`;
}

function formatMaskedSummary(maskedCounts, totalMaskedCount) {
  let total = Number(totalMaskedCount);
  const parts = [];
  if (maskedCounts && typeof maskedCounts === "object") {
    let computed = 0;
    for (const [key, rawVal] of Object.entries(maskedCounts)) {
      const val = Number(rawVal);
      if (Number.isFinite(val) && val > 0) {
        const count = Math.floor(val);
        computed += count;
        parts.push(`${key}:${count}`);
      }
    }
    if (!Number.isFinite(total)) {
      total = computed;
    }
  }
  if (!Number.isFinite(total) || total <= 0) {
    return "0건";
  }
  return parts.length > 0 ? `총 ${Math.floor(total)}건 (${parts.join(", ")})` : `총 ${Math.floor(total)}건`;
}

/**
 * Build privacy-preserving Discord webhook payload for a completed meeting run.
 * Strictly allowlists metadata fields only; never includes transcript, summary, or raw PII.
 */
export function buildDiscordCompletedPayload({
  sourceFileName = "",
  outputFileName = "",
  outputFileId = "",
  outputFileUrl = "",
  durationSeconds = null,
  maskedCounts = null,
  totalMaskedCount = undefined,
  summaryFallback = false,
  timestamp = new Date().toISOString(),
} = {}) {
  const safeSource = sanitizeShortMeta(sourceFileName, "알 수 없음");
  const safeOutput = sanitizeShortMeta(outputFileName, "-");
  const resolvedUrl =
    typeof outputFileUrl === "string" && outputFileUrl.trim()
      ? outputFileUrl.trim()
      : buildDriveFileUrl(outputFileId);

  const statusText = summaryFallback ? "완료 (요약 Fallback — 전사록 보존)" : "완료";

  const fields = [
    { name: "원본 파일", value: safeSource, inline: false },
    { name: "결과 파일", value: safeOutput, inline: false },
    { name: "상태", value: statusText, inline: true },
    { name: "소요 시간", value: formatDurationKorean(durationSeconds), inline: true },
    { name: "마스킹 건수", value: formatMaskedSummary(maskedCounts, totalMaskedCount), inline: true },
  ];
  if (resolvedUrl) {
    fields.push({ name: "Drive 링크", value: `[회의록 열기](${resolvedUrl})`, inline: false });
  }

  return {
    content: `[회의록 자동화] ${statusText}: ${safeSource}`,
    embeds: [
      {
        title: summaryFallback ? "회의록 생성 완료 (요약 Fallback)" : "회의록 생성 완료",
        color: summaryFallback ? COLOR_WARNING : COLOR_SUCCESS,
        fields,
        timestamp,
      },
    ],
  };
}

/**
 * Build privacy-preserving Discord webhook payload for a duplicate-skipped file.
 */
export function buildDiscordDuplicateSkippedPayload({
  sourceFileName = "",
  existingOutputFileName = "",
  existingOutputFileId = "",
  existingOutputFileUrl = "",
  matchType = "MD5",
  durationSeconds = null,
  timestamp = new Date().toISOString(),
} = {}) {
  const safeSource = sanitizeShortMeta(sourceFileName, "알 수 없음");
  const safeExisting = sanitizeShortMeta(existingOutputFileName, "-");
  const safeMatch = sanitizeShortMeta(matchType, "MD5");
  const resolvedUrl =
    typeof existingOutputFileUrl === "string" && existingOutputFileUrl.trim()
      ? existingOutputFileUrl.trim()
      : buildDriveFileUrl(existingOutputFileId);

  const fields = [
    { name: "원본 파일", value: safeSource, inline: false },
    { name: "상태", value: `중복 스킵 (${safeMatch} 일치)`, inline: true },
    { name: "소요 시간", value: formatDurationKorean(durationSeconds), inline: true },
    { name: "기존 결과 파일", value: safeExisting, inline: false },
  ];
  if (resolvedUrl) {
    fields.push({ name: "Drive 링크", value: `[기존 회의록 열기](${resolvedUrl})`, inline: false });
  }

  return {
    content: `[회의록 자동화] 중복 스킵: ${safeSource}`,
    embeds: [
      {
        title: "중복 파일 감지 — AI 호출 생략",
        color: COLOR_WARNING,
        fields,
        timestamp,
      },
    ],
  };
}

/**
 * Build privacy-preserving Discord webhook payload for a failed meeting run.
 */
export function buildDiscordFailedPayload({
  sourceFileName = "",
  sourceFileId = "",
  sourceFileUrl = "",
  stage = "UNKNOWN",
  errorCode = "PROCESSING_ERROR",
  durationSeconds = null,
  cleanupSummary = null,
  timestamp = new Date().toISOString(),
} = {}) {
  const safeSource = sanitizeShortMeta(sourceFileName, "알 수 없음");
  const safeStage = sanitizeShortMeta(stage, "UNKNOWN");
  const safeError = sanitizeShortMeta(errorCode, "PROCESSING_ERROR");
  const resolvedUrl =
    typeof sourceFileUrl === "string" && sourceFileUrl.trim()
      ? sourceFileUrl.trim()
      : buildDriveFileUrl(sourceFileId);

  const fields = [
    { name: "원본 파일", value: safeSource, inline: false },
    { name: "상태", value: "실패 (failed 폴더 격리)", inline: true },
    { name: "실패 단계", value: safeStage, inline: true },
    { name: "소요 시간", value: formatDurationKorean(durationSeconds), inline: true },
    { name: "오류 코드", value: safeError, inline: false },
  ];

  if (cleanupSummary && typeof cleanupSummary === "object") {
    const fileCleaned = cleanupSummary.geminiFileDeleted ? "삭제됨" : "해당없음/미확인";
    const interactionCleaned = cleanupSummary.interactionDeleted ? "삭제됨" : "해당없음/미확인";
    fields.push({
      name: "임시 리소스 정리",
      value: `Files API: ${fileCleaned} / Interaction: ${interactionCleaned}`,
      inline: false,
    });
  }

  if (resolvedUrl) {
    fields.push({ name: "원본 Drive 링크", value: `[원본 파일 열기](${resolvedUrl})`, inline: false });
  }

  return {
    content: `[회의록 자동화] 처리 실패 (${safeStage}): ${safeSource}`,
    embeds: [
      {
        title: "회의록 처리 실패",
        color: COLOR_ERROR,
        fields,
        timestamp,
      },
    ],
  };
}
