import { DEFAULT_MEETING_CONFIG } from "./config.mjs";
import { createEmptyMaskedCounts } from "./masking.mjs";
import { SUMMARY_FALLBACK_WARNING } from "./summarize.mjs";

const AUDIO_EXT_RE = /\.(mp3|m4a|wav|ogg|flac|aac|webm)$/i;
const FORBIDDEN_FILENAME_CHARS_RE = /[<>:"/\\|?*\x00-\x1f\x7f]/g;
const MAX_BASENAME_LENGTH = 100;

function formatDateYmd(dateInput) {
  if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    const ymdMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (ymdMatch) {
      return ymdMatch[1];
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  } else if (dateInput instanceof Date && !Number.isNaN(dateInput.getTime())) {
    return dateInput.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Sanitize an audio source filename into a safe markdown basename without path traversal or forbidden chars.
 */
export function sanitizeFilenameBasename(rawFilename) {
  if (typeof rawFilename !== "string" || !rawFilename.trim()) {
    return "meeting";
  }

  // Strip directory components for both POSIX and Windows separators
  const leaf = rawFilename.split(/[\\/]/).pop() ?? "";
  const withoutExt = leaf.replace(AUDIO_EXT_RE, "");

  const cleaned = withoutExt
    .replace(/\.\.+/g, "_")
    .replace(FORBIDDEN_FILENAME_CHARS_RE, "_")
    .replace(/\s+/g, " ")
    .replace(/_+/g, "_")
    .replace(/^[\s._-]+|[\s._-]+$/g, "")
    .slice(0, MAX_BASENAME_LENGTH)
    .replace(/[\s._-]+$/g, "");

  return cleaned || "meeting";
}

/**
 * Build a safe output markdown filename in YYYY-MM-DD_<sanitized_basename>.md format.
 */
export function buildOutputMarkdownFilename({ date, sourceFileName } = {}) {
  const ymd = formatDateYmd(date);
  const basename = sanitizeFilenameBasename(sourceFileName);
  return `${ymd}_${basename}.md`;
}

/**
 * Build Google Drive v3 appProperties metadata for idempotency tracking.
 */
export function buildOutputDriveAppProperties({
  sourceFileId,
  sourceMd5 = "",
  processedAt = new Date().toISOString(),
  pipelineVersion = DEFAULT_MEETING_CONFIG.pipelineVersion,
} = {}) {
  const safeFileId = typeof sourceFileId === "string" ? sourceFileId.trim() : "";
  if (!safeFileId) {
    throw new Error("sourceFileId is required for Drive appProperties");
  }
  const safeMd5 = typeof sourceMd5 === "string" ? sourceMd5.trim().toLowerCase() : "";
  const safeProcessedAt =
    typeof processedAt === "string" && processedAt.trim()
      ? processedAt.trim()
      : new Date().toISOString();
  const safeVersion =
    typeof pipelineVersion === "string" && pipelineVersion.trim()
      ? pipelineVersion.trim()
      : DEFAULT_MEETING_CONFIG.pipelineVersion;

  return {
    sourceFileId: safeFileId,
    sourceMd5: safeMd5,
    processedAt: safeProcessedAt,
    pipelineVersion: safeVersion,
  };
}

function escapeTableCell(value) {
  return String(value ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function normalizeMaskedCounts(counts) {
  const base = createEmptyMaskedCounts();
  if (!counts || typeof counts !== "object") {
    return base;
  }
  for (const key of Object.keys(base)) {
    const val = Number(counts[key]);
    base[key] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  }
  return base;
}

function renderFrontmatter({
  title,
  date,
  sourceFileName,
  sourceFileId,
  sourceMd5,
  transcribeModel,
  summaryModel,
  maskingApplied,
  maskedCounts,
  summaryFallback,
  keywords,
}) {
  const safeKeywords = Array.isArray(keywords)
    ? keywords.filter((kw) => typeof kw === "string" && kw.trim()).map((kw) => kw.trim())
    : [];

  return [
    "---",
    `title: ${JSON.stringify(title)}`,
    `date: ${JSON.stringify(date)}`,
    `source_file: ${JSON.stringify(sourceFileName)}`,
    `source_file_id: ${JSON.stringify(sourceFileId)}`,
    `source_md5: ${JSON.stringify(sourceMd5)}`,
    `transcribe_model: ${JSON.stringify(transcribeModel)}`,
    `summary_model: ${JSON.stringify(summaryModel)}`,
    `masking_applied: ${Boolean(maskingApplied)}`,
    "masked_counts:",
    `  phone: ${maskedCounts.phone}`,
    `  email: ${maskedCounts.email}`,
    `  id_num: ${maskedCounts.id_num}`,
    `  account: ${maskedCounts.account}`,
    `  secret: ${maskedCounts.secret}`,
    `  ip: ${maskedCounts.ip}`,
    `  custom: ${maskedCounts.custom}`,
    `summary_fallback: ${Boolean(summaryFallback)}`,
    `keywords: ${JSON.stringify(safeKeywords)}`,
    "---",
  ].join("\n");
}

function renderSummarySections(summary, summaryFallback, warningMessage) {
  if (summaryFallback) {
    const notice = warningMessage || SUMMARY_FALLBACK_WARNING;
    return [
      `# ${summary.title || "회의록 (요약 생성 실패)"}`,
      "",
      "## 요약 안내",
      `> ⚠️ **${notice}**`,
    ].join("\n");
  }

  const lines = [`# ${summary.title}`, "", "## 핵심 요약", summary.executive_summary, ""];

  lines.push("## 안건별 논의");
  if (Array.isArray(summary.agenda_items) && summary.agenda_items.length > 0) {
    for (const agenda of summary.agenda_items) {
      lines.push(`### ${agenda.topic || "주요 안건"}`);
      if (agenda.summary) {
        lines.push(agenda.summary);
      }
      if (Array.isArray(agenda.key_points) && agenda.key_points.length > 0) {
        for (const point of agenda.key_points) {
          lines.push(`- ${point}`);
        }
      }
      lines.push("");
    }
  } else {
    lines.push("- 별도 안건 없음", "");
  }

  lines.push("## 결정 사항");
  if (Array.isArray(summary.decisions) && summary.decisions.length > 0) {
    for (const decision of summary.decisions) {
      lines.push(`- ${decision}`);
    }
  } else {
    lines.push("- 결정 사항 없음");
  }
  lines.push("");

  lines.push("## 액션 아이템");
  lines.push("| 담당 화자 | 할 일 | 기한 | 우선순위 |");
  lines.push("| :--- | :--- | :--- | :--- |");
  if (Array.isArray(summary.action_items) && summary.action_items.length > 0) {
    for (const action of summary.action_items) {
      lines.push(
        `| ${escapeTableCell(action.owner_speaker || "미지정")} | ${escapeTableCell(action.task)} | ${escapeTableCell(action.due_date || "미정")} | ${escapeTableCell(action.priority || "보통")} |`,
      );
    }
  } else {
    lines.push("| - | 액션 아이템 없음 | - | - |");
  }
  lines.push("");

  lines.push("## 오픈 이슈 / 확인 필요");
  if (Array.isArray(summary.open_issues) && summary.open_issues.length > 0) {
    for (const issue of summary.open_issues) {
      lines.push(`- ${issue}`);
    }
  } else {
    lines.push("- 오픈 이슈 없음");
  }

  return lines.join("\n");
}

function renderTranscriptSection(maskedTranscript) {
  const lines = ["## 전체 전사록 (익명화·마스킹 적용)"];
  const segments = Array.isArray(maskedTranscript?.segments) ? maskedTranscript.segments : [];

  if (segments.length > 0) {
    for (const seg of segments) {
      if (!seg || typeof seg.text !== "string" || !seg.text.trim()) {
        continue;
      }
      const ts = seg.start ? `\`[${seg.start}]\` ` : "";
      const speaker = typeof seg.speaker === "string" && seg.speaker.trim() ? seg.speaker.trim() : "화자 A";
      lines.push(`- ${ts}**${speaker}**: ${seg.text.trim()}`);
    }
  } else if (typeof maskedTranscript?.text === "string" && maskedTranscript.text.trim()) {
    lines.push(maskedTranscript.text.trim());
  } else {
    lines.push("- 전사 내용 없음");
  }

  return lines.join("\n");
}

/**
 * Render unified meeting markdown (YAML Frontmatter + structured minutes + --- + masked transcript)
 * along with safe output filename and Drive appProperties metadata.
 */
export function renderMeetingMarkdown({
  summaryResult = {},
  maskedTranscript = {},
  metadata = {},
} = {}) {
  const dateYmd = formatDateYmd(metadata.date ?? metadata.processedAt);
  const sourceFileName = typeof metadata.sourceFileName === "string" ? metadata.sourceFileName.trim() : "";
  const sourceFileId = typeof metadata.sourceFileId === "string" ? metadata.sourceFileId.trim() : "";
  const sourceMd5 = typeof metadata.sourceMd5 === "string" ? metadata.sourceMd5.trim().toLowerCase() : "";
  const transcribeModel =
    typeof metadata.transcribeModel === "string" && metadata.transcribeModel.trim()
      ? metadata.transcribeModel.trim()
      : DEFAULT_MEETING_CONFIG.models.transcribe;
  const summaryModel =
    typeof metadata.summaryModel === "string" && metadata.summaryModel.trim()
      ? metadata.summaryModel.trim()
      : DEFAULT_MEETING_CONFIG.models.summary;
  const processedAt =
    typeof metadata.processedAt === "string" && metadata.processedAt.trim()
      ? metadata.processedAt.trim()
      : new Date().toISOString();
  const pipelineVersion =
    typeof metadata.pipelineVersion === "string" && metadata.pipelineVersion.trim()
      ? metadata.pipelineVersion.trim()
      : DEFAULT_MEETING_CONFIG.pipelineVersion;

  const summaryFallback = Boolean(summaryResult.summary_fallback);
  const summary = summaryResult.summary ?? {
    title: sanitizeFilenameBasename(sourceFileName),
    executive_summary: "",
    agenda_items: [],
    decisions: [],
    action_items: [],
    open_issues: [],
    keywords: [],
  };

  const title =
    typeof summary.title === "string" && summary.title.trim()
      ? summary.title.trim()
      : sanitizeFilenameBasename(sourceFileName);

  const maskedCounts = normalizeMaskedCounts(maskedTranscript.masked_counts);
  const maskingApplied = maskedTranscript.masking_applied !== false;

  const frontmatter = renderFrontmatter({
    title,
    date: dateYmd,
    sourceFileName,
    sourceFileId,
    sourceMd5,
    transcribeModel,
    summaryModel,
    maskingApplied,
    maskedCounts,
    summaryFallback,
    keywords: summary.keywords,
  });

  const upperSection = renderSummarySections(
    { ...summary, title },
    summaryFallback,
    summaryResult.warningMessage,
  );
  const lowerSection = renderTranscriptSection(maskedTranscript);

  const markdown = `${frontmatter}\n\n${upperSection}\n\n---\n\n${lowerSection}\n`;
  const fileName = buildOutputMarkdownFilename({ date: dateYmd, sourceFileName });
  const appProperties = sourceFileId
    ? buildOutputDriveAppProperties({
        sourceFileId,
        sourceMd5,
        processedAt,
        pipelineVersion,
      })
    : null;

  return {
    fileName,
    markdown,
    appProperties,
  };
}
