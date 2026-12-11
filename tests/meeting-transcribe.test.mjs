import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFilesUploadStartRequest,
  buildFilesUploadFinalizeRequest,
  extractResumableUploadUrl,
  parseUploadedFileMetadata,
  buildFilesGetRequest,
  evaluateFileState,
  buildFilesDeleteRequest,
  normalizeGeminiAudioMimeType,
} from "../scripts/lib/meeting/gemini-files.mjs";
import {
  GEMINI_INTERACTIONS_URL,
  GEMINI_API_REVISION,
  STEP1_TRANSCRIBE_SCHEMA,
  buildStep1TranscribeRequest,
  buildInteractionGetRequest,
  buildInteractionCancelRequest,
  buildInteractionDeleteRequest,
  evaluateInteractionStatus,
  extractInteractionModelText,
  parseStep1TranscriptResponse,
} from "../scripts/lib/meeting/transcribe.mjs";
import {
  parseTimestampToSeconds,
  formatTimestamp,
  shouldUseWindowedTranscription,
  createWindowCursor,
  advanceWindowCursor,
  mergeTranscriptWindows,
  stepWindowedTranscriptionState,
} from "../scripts/lib/meeting/transcript-merge.mjs";

test("Gemini Files API resumable upload builders, metadata parser, state evaluation, and delete builder", () => {
  const startReq = buildFilesUploadStartRequest({
    displayName: "weekly-sync.mp3",
    mimeType: "audio/mpeg",
    numBytes: 12_345_678,
  });
  assert.equal(startReq.method, "POST");
  assert.equal(startReq.url, "https://generativelanguage.googleapis.com/upload/v1beta/files");
  assert.equal(startReq.headers["X-Goog-Upload-Protocol"], "resumable");
  assert.equal(startReq.headers["X-Goog-Upload-Command"], "start");
  assert.equal(startReq.headers["X-Goog-Upload-Header-Content-Length"], "12345678");
  assert.equal(startReq.headers["X-Goog-Upload-Header-Content-Type"], "audio/mpeg");
  assert.equal(startReq.headers["Content-Type"], "application/json");
  assert.deepEqual(startReq.body, { file: { display_name: "weekly-sync.mp3" } });

  assert.equal(
    extractResumableUploadUrl({ "X-Goog-Upload-URL": "https://upload.example/session-1" }),
    "https://upload.example/session-1",
  );
  assert.equal(
    extractResumableUploadUrl(new Headers({ "x-goog-upload-url": "https://upload.example/session-2" })),
    "https://upload.example/session-2",
  );
  assert.equal(extractResumableUploadUrl({}), null);

  const finalizeReq = buildFilesUploadFinalizeRequest({
    uploadUrl: "https://upload.example/session-1",
    numBytes: 12_345_678,
  });
  assert.equal(finalizeReq.method, "PUT");
  assert.equal(finalizeReq.url, "https://upload.example/session-1");
  assert.equal(finalizeReq.headers["Content-Length"], "12345678");
  assert.equal(finalizeReq.headers["X-Goog-Upload-Offset"], "0");
  assert.equal(finalizeReq.headers["X-Goog-Upload-Command"], "upload, finalize");

  const meta = parseUploadedFileMetadata({
    file: {
      name: "files/abc123xyz",
      uri: "https://generativelanguage.googleapis.com/v1beta/files/abc123xyz",
      mimeType: "audio/mpeg",
      state: "PROCESSING",
      sizeBytes: "12345678",
    },
  });
  assert.equal(meta.name, "files/abc123xyz");
  assert.equal(meta.uri, "https://generativelanguage.googleapis.com/v1beta/files/abc123xyz");
  assert.equal(meta.state, "PROCESSING");

  const getReq = buildFilesGetRequest("files/abc123xyz");
  assert.equal(getReq.method, "GET");
  assert.equal(getReq.url, "https://generativelanguage.googleapis.com/v1beta/files/abc123xyz");

  assert.equal(evaluateFileState({ state: "ACTIVE" }).action, "READY");
  assert.equal(evaluateFileState({ file: { state: "PROCESSING" } }).action, "POLL");
  const failedState = evaluateFileState({
    state: "FAILED",
    error: { message: "Unsupported codec" },
  });
  assert.equal(failedState.action, "FAIL");
  assert.match(failedState.errorMessage, /Unsupported codec/);

  const delReq = buildFilesDeleteRequest("files/abc123xyz");
  assert.equal(delReq.method, "DELETE");
  assert.equal(delReq.url, "https://generativelanguage.googleapis.com/v1beta/files/abc123xyz");

  // Reject unsafe file names (path traversal)
  assert.throws(() => buildFilesGetRequest("../etc/passwd"), /fileName/);
  assert.throws(() => buildFilesDeleteRequest("files/../../secret"), /fileName/);
  assert.throws(() => buildFilesUploadFinalizeRequest({ uploadUrl: "http://insecure", numBytes: 10 }), /uploadUrl/);

  // MIME normalization helper
  assert.equal(normalizeGeminiAudioMimeType("audio/x-m4a", "call.m4a"), "audio/m4a");
  assert.equal(normalizeGeminiAudioMimeType("application/octet-stream", "note.wav"), "audio/wav");
  assert.equal(normalizeGeminiAudioMimeType("audio/mpeg", "note.mp3"), "audio/mpeg");
});

test("buildStep1TranscribeRequest builds Interactions API v1beta payload with background, thinking_level low, max_output_tokens 131072, and JSON schema", () => {
  const req = buildStep1TranscribeRequest({
    fileUri: "https://generativelanguage.googleapis.com/v1beta/files/audio1",
    mimeType: "audio/mp3",
  });

  assert.equal(req.method, "POST");
  assert.equal(req.url, GEMINI_INTERACTIONS_URL);
  assert.equal(req.headers["Api-Revision"], GEMINI_API_REVISION);
  assert.equal(req.headers["Content-Type"], "application/json");

  assert.equal(req.body.model, "gemini-4-hydrogen");
  assert.equal(req.body.background, true);
  assert.equal("store" in req.body, false);
  assert.deepEqual(req.body.generation_config, {
    thinking_level: "low",
    max_output_tokens: 131072,
  });
  assert.equal(req.body.response_format.type, "text");
  assert.equal(req.body.response_format.mime_type, "application/json");
  assert.deepEqual(req.body.response_format.schema, STEP1_TRANSCRIBE_SCHEMA);

  assert.equal(req.body.input[0].type, "audio");
  assert.equal(req.body.input[0].uri, "https://generativelanguage.googleapis.com/v1beta/files/audio1");
  assert.equal(req.body.input[0].mime_type, "audio/mp3");
  assert.equal(req.body.input[1].type, "text");
  assert.ok(req.body.input[1].text.includes("화자 A"));

  // Windowed prompt includes exact time bounds
  const windowedReq = buildStep1TranscribeRequest({
    fileUri: "https://generativelanguage.googleapis.com/v1beta/files/audio1",
    mimeType: "audio/mp3",
    window: { index: 1, startSeconds: 1470, endSeconds: 2970, startLabel: "24:30", endLabel: "49:30" },
  });
  assert.ok(windowedReq.body.input[1].text.includes("24:30"));
  assert.ok(windowedReq.body.input[1].text.includes("49:30"));
});

test("Interaction status evaluation handles in_progress, queued, completed, incomplete, failed, cancelled, and timeout cancel+delete", () => {
  const getReq = buildInteractionGetRequest("int_123");
  assert.equal(getReq.method, "GET");
  assert.equal(getReq.url, "https://generativelanguage.googleapis.com/v1beta/interactions/int_123");
  assert.equal(getReq.headers["Api-Revision"], "2026-05-20");

  const cancelReq = buildInteractionCancelRequest("int_123");
  assert.equal(cancelReq.method, "POST");
  assert.equal(cancelReq.url, "https://generativelanguage.googleapis.com/v1beta/interactions/int_123/cancel");
  assert.equal(cancelReq.headers["Api-Revision"], "2026-05-20");

  const deleteReq = buildInteractionDeleteRequest("int_123");
  assert.equal(deleteReq.method, "DELETE");
  assert.equal(deleteReq.url, "https://generativelanguage.googleapis.com/v1beta/interactions/int_123");
  assert.equal(deleteReq.headers["Api-Revision"], "2026-05-20");

  assert.equal(evaluateInteractionStatus({ id: "int_1", status: "queued" }).action, "POLL");
  assert.equal(evaluateInteractionStatus({ id: "int_1", status: "in_progress" }).action, "POLL");

  const completed = evaluateInteractionStatus({ id: "int_1", status: "completed" });
  assert.equal(completed.action, "COMPLETE");
  assert.equal(completed.shouldDelete, true);
  assert.equal(completed.deleteRequest.method, "DELETE");

  const incomplete = evaluateInteractionStatus({ id: "int_1", status: "incomplete" });
  assert.equal(incomplete.action, "INCOMPLETE");
  assert.equal(incomplete.needsContinuation, true);
  assert.equal(incomplete.shouldDelete, true);

  const failed = evaluateInteractionStatus({
    id: "int_1",
    status: "failed",
    error: { code: "INTERNAL", message: "Backend error" },
  });
  assert.equal(failed.action, "FAIL");
  assert.equal(failed.shouldDelete, true);
  assert.match(failed.errorMessage, /Backend error/);

  const cancelled = evaluateInteractionStatus({ id: "int_1", status: "cancelled" });
  assert.equal(cancelled.action, "CANCELLED");
  assert.equal(cancelled.shouldDelete, true);

  const timedOut = evaluateInteractionStatus(
    { id: "int_1", status: "in_progress" },
    { timedOut: true },
  );
  assert.equal(timedOut.action, "CANCEL_AND_FAIL");
  assert.equal(timedOut.shouldCancel, true);
  assert.equal(timedOut.shouldDelete, true);
  assert.equal(timedOut.cancelRequest.url, "https://generativelanguage.googleapis.com/v1beta/interactions/int_1/cancel");
  assert.equal(timedOut.deleteRequest.url, "https://generativelanguage.googleapis.com/v1beta/interactions/int_1");
});

test("extractInteractionModelText concatenates all model_output text parts across multi-hop steps without relying on output_text", () => {
  const multiHopResponse = {
    id: "int_multi",
    status: "completed",
    // SDK-only convenience field must be ignored in favor of REST steps[]
    output_text: "SHOULD_BE_IGNORED",
    steps: [
      {
        type: "user_input",
        content: [{ type: "text", text: "IGNORE_USER_PROMPT" }],
      },
      {
        type: "thought",
        summary: [{ type: "text", text: "IGNORE_THOUGHT" }],
      },
      {
        type: "model_output",
        content: [
          { type: "text", text: '{"reached_end": true, "segments": [' },
          { type: "text", text: '{"start":"00:00","speaker":"화자 A","text":"첫 번째 발화"},' },
        ],
      },
      {
        type: "thought",
        summary: [{ type: "text", text: "IGNORE_SECOND_THOUGHT" }],
      },
      {
        type: "model_output",
        content: [
          { type: "text", text: '{"start":"00:15","speaker":"화자 B","text":"두 번째 발화"}]}' },
        ],
      },
    ],
  };

  const combined = extractInteractionModelText(multiHopResponse);
  assert.ok(!combined.includes("SHOULD_BE_IGNORED"));
  assert.ok(!combined.includes("IGNORE_USER_PROMPT"));
  assert.ok(!combined.includes("IGNORE_THOUGHT"));

  const parsed = parseStep1TranscriptResponse(multiHopResponse);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.fallback, false);
  assert.equal(parsed.reachedEnd, true);
  assert.equal(parsed.segments.length, 2);
  assert.equal(parsed.segments[0].text, "첫 번째 발화");
  assert.equal(parsed.segments[1].text, "두 번째 발화");
  assert.equal(parsed.lastTimestampSeconds, 15);

  // Markdown-fenced JSON is unwrapped cleanly
  const fenced = parseStep1TranscriptResponse({
    id: "int_fenced",
    status: "incomplete",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: '```json\n{"reached_end": true, "segments":[{"start":"01:00","speaker":"화자 A","text":"진행 중"}]}\n```',
          },
        ],
      },
    ],
  });
  assert.equal(fenced.ok, true);
  // status === "incomplete" forces reachedEnd to false so windowing continues
  assert.equal(fenced.reachedEnd, false);
  assert.equal(fenced.segments[0].startSeconds, 60);

  // Empty model output returns explicit structured error
  const empty = parseStep1TranscriptResponse({ id: "int_empty", status: "incomplete", steps: [] });
  assert.equal(empty.ok, false);
  assert.equal(empty.fallback, true);
  assert.equal(empty.parseError, "EMPTY_MODEL_OUTPUT");
  assert.deepEqual(empty.segments, []);
});

test("parseStep1TranscriptResponse falls back safely on broken JSON while preserving raw text", () => {
  const brokenJsonResponse = {
    id: "int_broken",
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: '{"reached_end": false, "segments": [{"start":"00:00","speaker":"화자 A","text":"중간에 잘린 텍스트',
          },
        ],
      },
    ],
  };

  const parsed = parseStep1TranscriptResponse(brokenJsonResponse);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.fallback, true);
  assert.ok(parsed.parseError);
  assert.ok(parsed.rawText.includes("중간에 잘린 텍스트"));
  assert.ok(parsed.segments.length >= 1);
  assert.ok(parsed.segments[0].text.includes("중간에 잘린 텍스트"));

  // Plain timestamped text fallback
  const plainTextResponse = {
    id: "int_plain",
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: "[00:05] 화자 A: 안녕하세요.\n[00:12] 화자 B: 회의 시작합시다.",
          },
        ],
      },
    ],
  };
  const plainParsed = parseStep1TranscriptResponse(plainTextResponse);
  assert.equal(plainParsed.ok, false);
  assert.equal(plainParsed.fallback, true);
  assert.equal(plainParsed.segments.length, 2);
  assert.equal(plainParsed.segments[0].start, "00:05");
  assert.equal(plainParsed.segments[1].speaker, "화자 B");
  assert.equal(plainParsed.segments[1].text, "회의 시작합시다.");
});

test("Window cursor triggers on >30m / reached_end:false / incomplete and advances 25m windows with 30s overlap until reached_end or maxWindows", () => {
  assert.equal(parseTimestampToSeconds("24:30"), 1470);
  assert.equal(parseTimestampToSeconds("01:14:05"), 4445);
  assert.equal(formatTimestamp(1470), "24:30");
  assert.equal(formatTimestamp(4440), "01:14:00");

  assert.equal(shouldUseWindowedTranscription({ estimatedDurationSeconds: 1800 }), false);
  assert.equal(shouldUseWindowedTranscription({ estimatedDurationSeconds: 1801 }), true);
  assert.equal(
    shouldUseWindowedTranscription({ estimatedDurationSeconds: 600, firstPassResult: { reachedEnd: false } }),
    true,
  );
  assert.equal(
    shouldUseWindowedTranscription({ estimatedDurationSeconds: 600, interactionStatus: "incomplete" }),
    true,
  );

  // 25m window + 30s overlap: 00:00~25:00 -> 24:30~49:30 -> 49:00~01:14:00
  const c0 = createWindowCursor();
  assert.equal(c0.done, false);
  assert.equal(c0.currentWindow.index, 0);
  assert.equal(c0.currentWindow.startSeconds, 0);
  assert.equal(c0.currentWindow.endSeconds, 1500);
  assert.equal(c0.currentWindow.startLabel, "00:00");
  assert.equal(c0.currentWindow.endLabel, "25:00");

  const c1 = advanceWindowCursor(c0, { reachedEnd: false });
  assert.equal(c1.done, false);
  assert.equal(c1.currentWindow.index, 1);
  assert.equal(c1.currentWindow.startSeconds, 1470);
  assert.equal(c1.currentWindow.endSeconds, 2970);
  assert.equal(c1.currentWindow.startLabel, "24:30");
  assert.equal(c1.currentWindow.endLabel, "49:30");

  const c2 = advanceWindowCursor(c1, { reachedEnd: false });
  assert.equal(c2.done, false);
  assert.equal(c2.currentWindow.index, 2);
  assert.equal(c2.currentWindow.startSeconds, 2940);
  assert.equal(c2.currentWindow.endSeconds, 4440);
  assert.equal(c2.currentWindow.startLabel, "49:00");
  assert.equal(c2.currentWindow.endLabel, "01:14:00");

  // Stops immediately when reachedEnd === true
  const cDone = advanceWindowCursor(c2, { reachedEnd: true });
  assert.equal(cDone.done, true);
  assert.equal(cDone.stopReason, "REACHED_END");
  assert.equal(cDone.currentWindow, null);

  // Stops when maxWindows is reached
  let capped = createWindowCursor({ maxWindows: 2 });
  capped = advanceWindowCursor(capped, { reachedEnd: false });
  assert.equal(capped.done, false);
  capped = advanceWindowCursor(capped, { reachedEnd: false });
  assert.equal(capped.done, true);
  assert.equal(capped.stopReason, "MAX_WINDOWS_REACHED");
});

test("mergeTranscriptWindows deduplicates 30s overlap boundary utterances, sorts monotonically, and normalizes speaker labels", () => {
  const window0 = {
    windowIndex: 0,
    startSeconds: 0,
    endSeconds: 1500,
    segments: [
      { start: "00:05", speaker: "Speaker A", text: "오늘 배포 일정 논의 시작하겠습니다." },
      { start: "24:35", speaker: "화자B", text: "다음 분기 배포 일정을 1월 15일로 확정하겠습니다." },
      { start: "24:48", speaker: "화자 A", text: "네, QA 일정도 같이 맞추겠습니다." },
    ],
  };

  const window1 = {
    windowIndex: 1,
    startSeconds: 1470,
    endSeconds: 2970,
    segments: [
      // Overlap duplicate with slight timestamp drift & spacing difference
      { start: "24:37", speaker: "화자 B", text: "다음분기 배포 일정을 1월 15일로 확정하겠습니다" },
      // Overlap duplicate with minor punctuation difference
      { start: "24:50", speaker: "Speaker A", text: "네 QA 일정도 같이 맞추겠습니다." },
      // Genuine new utterance after overlap
      { start: "25:05", speaker: "참석자 3", text: "인프라 모니터링 알람 기준도 정리해야 합니다." },
      // Out-of-order timestamp test
      { start: "25:02", speaker: "화자 A", text: "추가로 보안 점검 체크리스트 공유드립니다." },
    ],
  };

  const merged = mergeTranscriptWindows([window0, window1]);
  assert.equal(merged.duplicatesRemoved, 2);
  assert.equal(merged.segments.length, 5);

  // Monotonically sorted timestamps
  const timestamps = merged.segments.map((s) => s.startSeconds);
  assert.deepEqual(timestamps, [5, 1475, 1488, 1502, 1505]);

  // Normalized speaker labels: 화자 A, 화자 B, 화자 C
  assert.deepEqual(
    merged.segments.map((s) => s.speaker),
    ["화자 A", "화자 B", "화자 A", "화자 A", "화자 C"],
  );
  assert.equal(merged.segments[3].text, "추가로 보안 점검 체크리스트 공유드립니다.");
  assert.equal(merged.segments[4].text, "인프라 모니터링 알람 기준도 정리해야 합니다.");
});

test("stepWindowedTranscriptionState discards truncated JSON fallbacks across first and windowed passes while preserving emergency fallback when all passes fail", () => {
  // 1. Truncated 1st pass -> discarded, restarts from 00:00, clean windowed merge leaves no JSON artifact
  const brokenFirstPass = parseStep1TranscriptResponse({
    id: "int_trunc_1",
    status: "incomplete",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: '{"reached_end":false,"segments":[{"start":"00:00","speaker":"화자 A","text":"잘린 원문',
          },
        ],
      },
    ],
  });
  assert.equal(brokenFirstPass.fallback, true);
  assert.equal(brokenFirstPass.fallbackKind, "RAW_TEXT");

  const t1 = stepWindowedTranscriptionState({
    transcribeState: null,
    parsed: brokenFirstPass,
    interactionStatus: "incomplete",
  });
  assert.equal(t1.hasMoreWindows, true);
  assert.equal(t1.transcribeState.collectedWindows.length, 0);
  assert.equal(t1.transcribeState.cursor.currentWindow.startSeconds, 0);
  assert.equal(t1.transcribeState.passCount, 1);

  const goodWin0 = parseStep1TranscriptResponse({
    id: "int_win_0",
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: JSON.stringify({
              reached_end: true,
              segments: [
                { start: "00:02", speaker: "화자 A", text: "정상 복구된 첫 발화입니다." },
                { start: "01:10", speaker: "화자 B", text: "정상 복구된 둘째 발화입니다." },
              ],
            }),
          },
        ],
      },
    ],
  });
  const t2 = stepWindowedTranscriptionState({
    transcribeState: t1.transcribeState,
    parsed: goodWin0,
    interactionStatus: "completed",
  });
  assert.equal(t2.hasMoreWindows, false);
  assert.equal(t2.mergedTranscript.segments.length, 2);
  assert.equal(t2.mergedTranscript.fallbackText, "");
  assert.equal(
    t2.mergedTranscript.segments.some((s) => s.text.includes('{"reached_end"')),
    false,
  );

  // 2. If all passes fail JSON parsing (0 structured segments), emergency fallbackText is preserved
  const capConfig = { chunking: { thresholdMinutes: 30, windowMinutes: 25, overlapSeconds: 30, maxWindows: 1 } };
  const f1 = stepWindowedTranscriptionState({
    transcribeState: null,
    parsed: brokenFirstPass,
    interactionStatus: "incomplete",
    config: capConfig,
  });
  const f2 = stepWindowedTranscriptionState({
    transcribeState: f1.transcribeState,
    parsed: brokenFirstPass,
    interactionStatus: "completed",
    config: capConfig,
  });
  assert.equal(f2.hasMoreWindows, false);
  assert.equal(f2.mergedTranscript.segments.length, 0);
  assert.ok(f2.mergedTranscript.fallbackText.includes("잘린 원문"));
});

test("stepWindowedTranscriptionState resumes mid-truncated incomplete window from lastTimestamp-overlap and retries/fails broken windows without skipping audio", () => {
  const initialState = {
    cursor: createWindowCursor({ windowMinutes: 25, overlapSeconds: 30, maxWindows: 10, startSeconds: 0 }),
    collectedWindows: [],
    fallbackTexts: [],
    previousSpeakers: [],
    passCount: 1,
    windowRetryCount: 0,
  };

  // 1. Window 0 (00:00~25:00) is incomplete and stopped at 10:00 (600s) -> must resume at 09:30 (570s), NOT 24:30 (1470s)
  const partialWin0 = parseStep1TranscriptResponse({
    id: "int_win0_partial",
    status: "incomplete",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: JSON.stringify({
              reached_end: false,
              segments: [
                { start: "00:05", speaker: "화자 A", text: "오프닝 발언입니다." },
                { start: "10:00", speaker: "화자 B", text: "여기까지 전사되고 출력이 잘렸습니다." },
              ],
            }),
          },
        ],
      },
    ],
  });

  const afterPartial = stepWindowedTranscriptionState({
    transcribeState: initialState,
    parsed: partialWin0,
    interactionStatus: "incomplete",
  });
  assert.equal(afterPartial.hasMoreWindows, true);
  assert.equal(afterPartial.transcribeState.collectedWindows.length, 1);
  assert.equal(afterPartial.transcribeState.cursor.currentWindow.startSeconds, 570);
  assert.equal(afterPartial.transcribeState.cursor.currentWindow.startLabel, "09:30");

  // 2. Next window (09:30~34:30) returns broken JSON -> retries the EXACT SAME window (570s) instead of jumping ahead
  const brokenWin = parseStep1TranscriptResponse({
    id: "int_win1_broken",
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [{ type: "text", text: '{"reached_end":false,"segments":[{"start":"09:35","text":"깨짐' }],
      },
    ],
  });

  const retry1 = stepWindowedTranscriptionState({
    transcribeState: afterPartial.transcribeState,
    parsed: brokenWin,
    interactionStatus: "completed",
  });
  assert.equal(retry1.hasMoreWindows, true);
  assert.equal(retry1.transcribeState.cursor.currentWindow.startSeconds, 570);
  assert.equal(retry1.transcribeState.windowRetryCount, 1);

  const retry2 = stepWindowedTranscriptionState({
    transcribeState: retry1.transcribeState,
    parsed: brokenWin,
    interactionStatus: "completed",
  });
  assert.equal(retry2.hasMoreWindows, true);
  assert.equal(retry2.transcribeState.cursor.currentWindow.startSeconds, 570);
  assert.equal(retry2.transcribeState.windowRetryCount, 2);

  // 3. Exhausting retries when prior valid windows exist must fail explicitly rather than omitting the window silently
  assert.throws(
    () =>
      stepWindowedTranscriptionState({
        transcribeState: retry2.transcribeState,
        parsed: brokenWin,
        interactionStatus: "completed",
      }),
    /STEP1_WINDOW_FAILED/,
  );

  // 4. Succeeding on retry1 recovers seamlessly with zero missing gap
  const recoveredWin = parseStep1TranscriptResponse({
    id: "int_win1_ok",
    status: "completed",
    steps: [
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: JSON.stringify({
              reached_end: true,
              segments: [
                { start: "10:00", speaker: "화자 B", text: "여기까지 전사되고 출력이 잘렸습니다." },
                { start: "15:20", speaker: "화자 A", text: "누락 없이 이어진 후반 발언입니다." },
              ],
            }),
          },
        ],
      },
    ],
  });
  const done = stepWindowedTranscriptionState({
    transcribeState: retry1.transcribeState,
    parsed: recoveredWin,
    interactionStatus: "completed",
  });
  assert.equal(done.hasMoreWindows, false);
  assert.equal(done.mergedTranscript.segments.length, 3);
  assert.equal(done.mergedTranscript.duplicatesRemoved, 1);
  assert.equal(done.mergedTranscript.fallbackText, "");
});
