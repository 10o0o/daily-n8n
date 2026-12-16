import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_STEP2_THINKING_LEVEL,
  STEP2_SUMMARY_SCHEMA,
  buildStep2SummaryRequest,
  parseStep2SummaryResponse,
} from "../scripts/lib/meeting/summarize.mjs";
import {
  buildOutputDriveAppProperties,
  buildOutputMarkdownFilename,
  renderMeetingMarkdown,
  sanitizeFilenameBasename,
} from "../scripts/lib/meeting/markdown.mjs";
import {
  buildDiscordCompletedPayload,
  buildDiscordDuplicateSkippedPayload,
  buildDiscordFailedPayload,
} from "../scripts/lib/meeting/discord.mjs";

const SAMPLE_MASKED_TRANSCRIPT = {
  segments: [
    { startSeconds: 0, start: "00:00", speaker: "화자 A", text: "벤치마크 결과 공유하겠습니다." },
    { startSeconds: 18, start: "00:18", speaker: "화자 B", text: "연락처는 [PHONE]이고 담당자는 [구성원_A]입니다." },
  ],
  text: "[00:00] 화자 A: 벤치마크 결과 공유하겠습니다.\n[00:18] 화자 B: 연락처는 [PHONE]이고 담당자는 [구성원_A]입니다.",
  masking_applied: true,
  masked_counts: {
    phone: 1,
    email: 0,
    id_num: 0,
    account: 0,
    secret: 0,
    ip: 0,
    custom: 1,
  },
  total_masked_count: 2,
};

const SAMPLE_VALID_SUMMARY = {
  title: "모델 벤치마크 및 파인튜닝 계획 회의",
  executive_summary: "벤치마크 결과를 점검하고 파인튜닝 일정을 확정했습니다.",
  agenda_items: [
    {
      topic: "벤치마크 결과 리뷰",
      summary: "후보 모델의 정확도와 지연 시간을 비교했습니다.",
      key_points: ["정확도 4% 향상", "지연 시간 목표치 충족"],
    },
  ],
  decisions: ["차주 월요일부터 파인튜닝 파이프라인 착수"],
  action_items: [
    {
      owner_speaker: "화자 A",
      task: "학습 데이터셋 정제 | 스키마 점검",
      due_date: "2026-12-15",
      priority: "높음",
    },
  ],
  open_issues: ["GPU 쿼터 증설 승인 대기"],
  keywords: ["벤치마크", "파인튜닝"],
};

test("buildStep2SummaryRequest builds gemini-4-neon background request with masked text only and never includes audio file_uri", () => {
  const req = buildStep2SummaryRequest({
    maskedText: SAMPLE_MASKED_TRANSCRIPT.text,
    maskingApplied: true,
    sourceFileName: "weekly-sync.mp3",
    // Intentionally pass forbidden audio URI fields to verify they are ignored
    fileUri: "https://generativelanguage.googleapis.com/v1beta/files/secret-audio-123",
    audioUri: "https://generativelanguage.googleapis.com/v1beta/files/secret-audio-456",
  });

  assert.equal(req.method, "POST");
  assert.equal(req.url, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(req.headers["Api-Revision"], "2026-05-20");
  assert.equal(req.headers["Content-Type"], "application/json");
  assert.equal(req.body.model, "gemini-4-neon");
  assert.equal(req.body.background, true);
  assert.equal(req.body.generation_config.thinking_level, DEFAULT_STEP2_THINKING_LEVEL);
  assert.equal(req.body.generation_config.thinking_level, "medium");
  assert.equal(req.body.response_format.type, "text");
  assert.equal(req.body.response_format.mime_type, "application/json");
  assert.deepEqual(req.body.response_format.schema, STEP2_SUMMARY_SCHEMA);

  assert.equal(req.body.input.length, 1);
  assert.equal(req.body.input[0].type, "text");
  assert.match(req.body.input[0].text, /\[PHONE\]/);

  const serialized = JSON.stringify(req);
  assert.equal(serialized.includes("secret-audio-123"), false);
  assert.equal(serialized.includes("secret-audio-456"), false);
  assert.equal(serialized.includes('"type":"audio"'), false);
  assert.equal(serialized.includes("file_uri"), false);
});

test("buildStep2SummaryRequest rejects unmasked transcript input (fail-closed)", () => {
  assert.throws(
    () =>
      buildStep2SummaryRequest({
        maskedText: "010-1234-5678 원문",
        maskingApplied: false,
      }),
    /masked/i,
  );
  assert.throws(() => buildStep2SummaryRequest({ maskedText: "   ", maskingApplied: true }), /empty/i);
});

test("parseStep2SummaryResponse extracts multi-hop steps[] JSON and validates schema", () => {
  const fullJson = JSON.stringify(SAMPLE_VALID_SUMMARY);
  const splitIdx = Math.floor(fullJson.length / 2);
  const interaction = {
    id: "int-step2-1",
    status: "completed",
    steps: [
      { type: "thought", content: [{ type: "text", text: "internal thought" }] },
      { type: "model_output", content: [{ type: "text", text: fullJson.slice(0, splitIdx) }] },
      { type: "model_output", content: [{ type: "text", text: fullJson.slice(splitIdx) }] },
    ],
  };

  const result = parseStep2SummaryResponse(interaction);
  assert.equal(result.ok, true);
  assert.equal(result.summary_fallback, false);
  assert.equal(result.parseError, null);
  assert.equal(result.summary.title, SAMPLE_VALID_SUMMARY.title);
  assert.equal(result.summary.agenda_items.length, 1);
  assert.equal(result.summary.action_items[0].owner_speaker, "화자 A");
  assert.deepEqual(result.summary.keywords, ["벤치마크", "파인튜닝"]);
});

test("parseStep2SummaryResponse falls back safely on broken JSON or missing schema fields", () => {
  const brokenInteraction = {
    id: "int-step2-broken",
    status: "completed",
    steps: [{ type: "model_output", content: [{ type: "text", text: "{ invalid json" }] }],
  };
  const brokenResult = parseStep2SummaryResponse(brokenInteraction, {
    fallbackTitle: "원본 회의",
  });
  assert.equal(brokenResult.ok, false);
  assert.equal(brokenResult.summary_fallback, true);
  assert.match(brokenResult.parseError, /INVALID_JSON/);
  assert.match(brokenResult.warningMessage, /요약 자동 생성 실패/);
  assert.equal(brokenResult.summary.title, "원본 회의");

  const missingFieldInteraction = {
    id: "int-step2-missing",
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [{ type: "text", text: JSON.stringify({ title: "제목만 있음" }) }],
      },
    ],
  };
  const missingResult = parseStep2SummaryResponse(missingFieldInteraction);
  assert.equal(missingResult.ok, false);
  assert.equal(missingResult.summary_fallback, true);
  assert.match(missingResult.parseError, /INVALID_SCHEMA/);
});

test("sanitizeFilenameBasename and buildOutputMarkdownFilename strip traversal and forbidden characters", () => {
  assert.equal(
    sanitizeFilenameBasename("모델 벤치마크 테스트 및 파인튜닝 계획(5).mp3"),
    "모델 벤치마크 테스트 및 파인튜닝 계획(5)",
  );
  assert.equal(sanitizeFilenameBasename("../../etc/passwd:evil*?.m4a"), "passwd_evil");
  assert.equal(sanitizeFilenameBasename("..\\..\\secret\\file<name>.wav"), "file_name");
  assert.equal(sanitizeFilenameBasename("..."), "meeting");

  const mdFile = buildOutputMarkdownFilename({
    date: "2026-12-11T09:30:00Z",
    sourceFileName: "../dir/주간 회의: 12월*점검?.mp3",
  });
  assert.equal(mdFile, "2026-12-11_주간 회의_ 12월_점검.md");
  assert.equal(mdFile.includes(".."), false);
  assert.equal(mdFile.includes("/"), false);
  assert.equal(mdFile.includes("\\"), false);
});

test("renderMeetingMarkdown renders full frontmatter, structured minutes, transcript, and Drive appProperties", () => {
  const rendered = renderMeetingMarkdown({
    summaryResult: {
      ok: true,
      summary_fallback: false,
      summary: SAMPLE_VALID_SUMMARY,
    },
    maskedTranscript: SAMPLE_MASKED_TRANSCRIPT,
    metadata: {
      date: "2026-12-11",
      sourceFileName: "모델 벤치마크 테스트 및 파인튜닝 계획(5).mp3",
      sourceFileId: "1V2yQffE_xz_EqGjGzA3t85WYKDah19Xa",
      sourceMd5: "ABCDEF0123456789ABCDEF0123456789",
      transcribeModel: "gemini-4-hydrogen",
      summaryModel: "gemini-4-neon",
      processedAt: "2026-12-11T11:20:00.000Z",
      pipelineVersion: "1.0.0",
    },
  });

  assert.equal(rendered.fileName, "2026-12-11_모델 벤치마크 테스트 및 파인튜닝 계획(5).md");
  assert.deepEqual(rendered.appProperties, {
    sourceFileId: "1V2yQffE_xz_EqGjGzA3t85WYKDah19Xa",
    sourceMd5: "abcdef0123456789abcdef0123456789",
    processedAt: "2026-12-11T11:20:00.000Z",
    pipelineVersion: "1.0.0",
  });

  const md = rendered.markdown;
  assert.match(md, /^---\n/);
  assert.match(md, /title: "모델 벤치마크 및 파인튜닝 계획 회의"/);
  assert.match(md, /source_file_id: "1V2yQffE_xz_EqGjGzA3t85WYKDah19Xa"/);
  assert.match(md, /transcribe_model: "gemini-4-hydrogen"/);
  assert.match(md, /summary_model: "gemini-4-neon"/);
  assert.match(md, /masking_applied: true/);
  assert.match(md, /phone: 1/);
  assert.match(md, /custom: 1/);
  assert.match(md, /summary_fallback: false/);
  assert.match(md, /keywords: \["벤치마크","파인튜닝"\]/);

  assert.match(md, /## 핵심 요약/);
  assert.match(md, /## 안건별 논의/);
  assert.match(md, /## 결정 사항/);
  assert.match(md, /## 액션 아이템/);
  assert.match(md, /\| 화자 A \| 학습 데이터셋 정제 \\\| 스키마 점검 \| 2026-12-15 \| 높음 \|/);
  assert.match(md, /## 오픈 이슈 \/ 확인 필요/);
  assert.match(md, /\n---\n/);
  assert.match(md, /## 전체 전사록 \(익명화·마스킹 적용\)/);
  assert.match(md, /- `\[00:00\]` \*\*화자 A\*\*: 벤치마크 결과 공유하겠습니다\./);
  assert.match(md, /- `\[00:18\]` \*\*화자 B\*\*: 연락처는 \[PHONE\]이고 담당자는 \[구성원_A\]입니다\./);
});

test("renderMeetingMarkdown preserves masked transcript with warning section on summary fallback", () => {
  const rendered = renderMeetingMarkdown({
    summaryResult: {
      ok: false,
      summary_fallback: true,
      parseError: "INVALID_JSON: Unexpected token",
      warningMessage: "요약 자동 생성 실패 — 마스킹된 원문 전사록만 보존됨",
      summary: {
        title: "긴급 회의",
        executive_summary: "",
        agenda_items: [],
        decisions: [],
        action_items: [],
        open_issues: [],
        keywords: [],
      },
    },
    maskedTranscript: SAMPLE_MASKED_TRANSCRIPT,
    metadata: {
      date: "2026-12-11",
      sourceFileName: "urgent.m4a",
      sourceFileId: "file-urgent-1",
      sourceMd5: "11112222333344445555666677778888",
      processedAt: "2026-12-11T12:00:00.000Z",
    },
  });

  assert.match(rendered.markdown, /summary_fallback: true/);
  assert.match(rendered.markdown, /요약 자동 생성 실패 — 마스킹된 원문 전사록만 보존됨/);
  assert.match(rendered.markdown, /- `\[00:00\]` \*\*화자 A\*\*: 벤치마크 결과 공유하겠습니다\./);
  assert.match(rendered.markdown, /- `\[00:18\]` \*\*화자 B\*\*: 연락처는 \[PHONE\]이고 담당자는 \[구성원_A\]입니다\./);
});

test("buildOutputDriveAppProperties normalizes md5 and requires sourceFileId", () => {
  const props = buildOutputDriveAppProperties({
    sourceFileId: "file-99",
    sourceMd5: "AABBCC",
    processedAt: "2026-12-11T12:00:00.000Z",
  });
  assert.deepEqual(props, {
    sourceFileId: "file-99",
    sourceMd5: "aabbcc",
    processedAt: "2026-12-11T12:00:00.000Z",
    pipelineVersion: "1.0.0",
  });
  assert.throws(() => buildOutputDriveAppProperties({ sourceFileId: "" }), /sourceFileId/i);
});

test("Discord notification builders include only safe metadata and never leak transcript, summary, or raw PII", () => {
  const secretTranscript = "비밀 전사 원문 010-9876-5432 secret@company.co.kr AIzaSySuperSecretKeyValue1234567890";
  const secretSummary = "기밀 프로젝트 알파 매출 500억 요약 본문";

  const completed = buildDiscordCompletedPayload({
    sourceFileName: "meeting-01.mp3",
    outputFileName: "2026-12-11_meeting-01.md",
    outputFileId: "out-file-123",
    durationSeconds: 185,
    maskedCounts: SAMPLE_MASKED_TRANSCRIPT.masked_counts,
    summaryFallback: false,
    // Extra sensitive props must be ignored
    transcript: secretTranscript,
    executive_summary: secretSummary,
    summary: SAMPLE_VALID_SUMMARY,
  });

  const completedJson = JSON.stringify(completed);
  assert.match(completedJson, /meeting-01\.mp3/);
  assert.match(completedJson, /2026-12-11_meeting-01\.md/);
  assert.match(completedJson, /https:\/\/drive\.google\.com\/file\/d\/out-file-123\/view/);
  assert.match(completedJson, /3분 5초/);
  assert.match(completedJson, /2건/);
  assert.equal(completedJson.includes("비밀 전사 원문"), false);
  assert.equal(completedJson.includes("기밀 프로젝트 알파"), false);
  assert.equal(completedJson.includes("010-9876-5432"), false);
  assert.equal(completedJson.includes("secret@company.co.kr"), false);
  assert.equal(completedJson.includes("AIzaSySuperSecretKeyValue1234567890"), false);

  const skipped = buildDiscordDuplicateSkippedPayload({
    sourceFileName: "meeting-01.mp3",
    existingOutputFileName: "2026-12-11_meeting-01.md",
    existingOutputFileId: "out-file-123",
    matchType: "MD5",
    durationSeconds: 4,
    transcript: secretTranscript,
  });
  const skippedJson = JSON.stringify(skipped);
  assert.match(skippedJson, /중복 스킵/);
  assert.match(skippedJson, /MD5/);
  assert.match(skippedJson, /https:\/\/drive\.google\.com\/file\/d\/out-file-123\/view/);
  assert.equal(skippedJson.includes("비밀 전사 원문"), false);
  assert.equal(skippedJson.includes("010-9876-5432"), false);

  const failed = buildDiscordFailedPayload({
    sourceFileName: "meeting-02.m4a",
    sourceFileId: "src-file-999",
    stage: "STEP1_TRANSCRIBE",
    // Even if an upstream error string accidentally contains PII, it must be masked
    errorCode: "HTTP_500 contact 010-9876-5432 or secret@company.co.kr",
    durationSeconds: 62,
    cleanupSummary: { geminiFileDeleted: true, interactionDeleted: true },
    transcript: secretTranscript,
    executive_summary: secretSummary,
  });
  const failedJson = JSON.stringify(failed);
  assert.match(failedJson, /meeting-02\.m4a/);
  assert.match(failedJson, /STEP1_TRANSCRIBE/);
  assert.match(failedJson, /https:\/\/drive\.google\.com\/file\/d\/src-file-999\/view/);
  assert.equal(failedJson.includes("010-9876-5432"), false);
  assert.equal(failedJson.includes("secret@company.co.kr"), false);
  assert.equal(failedJson.includes("비밀 전사 원문"), false);
  assert.equal(failedJson.includes("기밀 프로젝트 알파"), false);
});
