import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MEETING_CONFIG,
  MEETING_FOLDER_NAMES,
  resolveMeetingConfig,
  buildDriveSubfolderLookupRequest,
  buildDriveCreateFolderRequest,
} from "../scripts/lib/meeting/config.mjs";
import {
  SUPPORTED_AUDIO_EXTENSIONS,
  isSupportedAudioFile,
  isPastCooldown,
  selectNextInboxAudioFile,
  evaluateDuplicateAndClaim,
  buildDriveMoveRequest,
  buildDriveListInboxRequest,
  buildDriveListOutputsRequest,
} from "../scripts/lib/meeting/ingest.mjs";

test("resolveMeetingConfig returns defaults and applies MEETING_* env overrides safely", () => {
  const defaults = resolveMeetingConfig({});
  assert.equal(defaults.folders.root, "1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS");
  assert.equal(defaults.folders.inbox, "1GU1T9gTxUcKlZD5ICYkr8egzStJokmYC");
  assert.equal(defaults.folders.outputs, "1S-MXxMir-nVmF4WDQQz9EcSwYko7v6PL");
  assert.equal(defaults.folders.processed, "1FqlwhCZsxdvVFO0XK2dff0f6JILUamSg");
  assert.equal(defaults.folders.processing, "");
  assert.equal(defaults.folders.failed, "");
  assert.equal(defaults.models.transcribe, "gemini-4-hydrogen");
  assert.equal(defaults.models.summary, "gemini-4-neon");
  assert.equal(defaults.cooldownSeconds, 60);
  assert.equal(defaults.chunking.thresholdMinutes, 30);
  assert.equal(defaults.chunking.windowMinutes, 25);
  assert.equal(defaults.chunking.overlapSeconds, 30);
  assert.deepEqual(MEETING_FOLDER_NAMES, ["inbox", "processing", "outputs", "processed", "failed"]);

  const overridden = resolveMeetingConfig({
    MEETING_ROOT_FOLDER_ID: "root-override",
    MEETING_INBOX_FOLDER_ID: "inbox-override",
    MEETING_PROCESSING_FOLDER_ID: "proc-123",
    MEETING_OUTPUTS_FOLDER_ID: "out-override",
    MEETING_PROCESSED_FOLDER_ID: "done-override",
    MEETING_FAILED_FOLDER_ID: "fail-456",
    MEETING_TRANSCRIBE_MODEL: "gemini-4-hydrogen-preview",
    MEETING_SUMMARY_MODEL: "gemini-4-neon-preview",
    MEETING_COOLDOWN_SECONDS: "90",
    MEETING_CHUNK_THRESHOLD_MINUTES: "40",
    MEETING_CHUNK_WINDOW_MINUTES: "20",
    MEETING_CHUNK_OVERLAP_SECONDS: "45",
  });
  assert.equal(overridden.folders.root, "root-override");
  assert.equal(overridden.folders.inbox, "inbox-override");
  assert.equal(overridden.folders.processing, "proc-123");
  assert.equal(overridden.folders.outputs, "out-override");
  assert.equal(overridden.folders.processed, "done-override");
  assert.equal(overridden.folders.failed, "fail-456");
  assert.equal(overridden.models.transcribe, "gemini-4-hydrogen-preview");
  assert.equal(overridden.models.summary, "gemini-4-neon-preview");
  assert.equal(overridden.cooldownSeconds, 90);
  assert.equal(overridden.chunking.thresholdMinutes, 40);
  assert.equal(overridden.chunking.windowMinutes, 20);
  assert.equal(overridden.chunking.overlapSeconds, 45);

  // Invalid numeric or blank env values fall back to defaults
  const fallback = resolveMeetingConfig({
    MEETING_INBOX_FOLDER_ID: "   ",
    MEETING_COOLDOWN_SECONDS: "-10",
    MEETING_CHUNK_WINDOW_MINUTES: "not-a-number",
    MEETING_CHUNK_OVERLAP_SECONDS: "NaN",
  });
  assert.equal(fallback.folders.inbox, DEFAULT_MEETING_CONFIG.folders.inbox);
  assert.equal(fallback.cooldownSeconds, 60);
  assert.equal(fallback.chunking.windowMinutes, 25);
  assert.equal(fallback.chunking.overlapSeconds, 30);
});

test("Drive subfolder lookup and create request builders construct valid Drive v3 payloads", () => {
  const lookup = buildDriveSubfolderLookupRequest("1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS", "processing");
  assert.equal(lookup.method, "GET");
  assert.equal(lookup.url, "https://www.googleapis.com/drive/v3/files");
  assert.ok(lookup.query.q.includes("'1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS' in parents"));
  assert.ok(lookup.query.q.includes("name = 'processing'"));
  assert.ok(lookup.query.q.includes("application/vnd.google-apps.folder"));

  const create = buildDriveCreateFolderRequest("1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS", "failed");
  assert.equal(create.method, "POST");
  assert.equal(create.url, "https://www.googleapis.com/drive/v3/files");
  assert.deepEqual(create.body, {
    name: "failed",
    mimeType: "application/vnd.google-apps.folder",
    parents: ["1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS"],
  });
});

test("isSupportedAudioFile filters by audio/* MIME or allowed extensions and rejects folders/trashed/other files", () => {
  assert.deepEqual(SUPPORTED_AUDIO_EXTENSIONS, [
    ".mp3",
    ".m4a",
    ".wav",
    ".ogg",
    ".flac",
    ".aac",
    ".webm",
  ]);

  assert.equal(isSupportedAudioFile({ name: "call.mp3", mimeType: "audio/mpeg" }), true);
  assert.equal(isSupportedAudioFile({ name: "voice.unknown", mimeType: "audio/x-m4a" }), true);
  assert.equal(isSupportedAudioFile({ name: "REC_01.M4A", mimeType: "application/octet-stream" }), true);
  assert.equal(isSupportedAudioFile({ name: "clip.webm", mimeType: "video/webm" }), true);
  assert.equal(isSupportedAudioFile({ name: "note.wav" }), true);

  assert.equal(isSupportedAudioFile({ name: "notes.txt", mimeType: "text/plain" }), false);
  assert.equal(isSupportedAudioFile({ name: "masking-rules.json", mimeType: "application/json" }), false);
  assert.equal(isSupportedAudioFile({ name: "slides.pdf", mimeType: "application/pdf" }), false);
  assert.equal(
    isSupportedAudioFile({ name: "archive.mp3", mimeType: "application/vnd.google-apps.folder" }),
    false,
  );
  assert.equal(
    isSupportedAudioFile({ name: "deleted.mp3", mimeType: "audio/mpeg", trashed: true }),
    false,
  );
  assert.equal(isSupportedAudioFile(null), false);
});

test("isPastCooldown enforces 60-second boundary accurately", () => {
  const nowMs = Date.parse("2026-12-11T10:01:00.000Z");

  // 59.999 seconds old -> still uploading (excluded)
  assert.equal(
    isPastCooldown({ modifiedTime: "2026-12-11T10:00:00.001Z" }, { nowMs, cooldownSeconds: 60 }),
    false,
  );
  // Exactly 60.000 seconds old -> allowed
  assert.equal(
    isPastCooldown({ modifiedTime: "2026-12-11T10:00:00.000Z" }, { nowMs, cooldownSeconds: 60 }),
    true,
  );
  // Future timestamp -> excluded
  assert.equal(
    isPastCooldown({ modifiedTime: "2026-12-11T10:02:00.000Z" }, { nowMs, cooldownSeconds: 60 }),
    false,
  );
  // Missing or invalid modifiedTime -> excluded
  assert.equal(isPastCooldown({}, { nowMs, cooldownSeconds: 60 }), false);
  assert.equal(isPastCooldown({ modifiedTime: "not-a-date" }, { nowMs, cooldownSeconds: 60 }), false);
});

test("selectNextInboxAudioFile picks the single oldest eligible audio file and handles empty lists", () => {
  const nowMs = Date.parse("2026-12-11T10:10:00.000Z");

  const emptyResult = selectNextInboxAudioFile([], { nowMs, cooldownSeconds: 60 });
  assert.equal(emptyResult.selected, null);
  assert.equal(emptyResult.eligibleCount, 0);

  const nullResult = selectNextInboxAudioFile(null, { nowMs, cooldownSeconds: 60 });
  assert.equal(nullResult.selected, null);

  const files = [
    {
      id: "file-doc",
      name: "readme.md",
      mimeType: "text/markdown",
      modifiedTime: "2026-12-11T09:00:00.000Z",
    },
    {
      id: "file-fresh",
      name: "uploading.m4a",
      mimeType: "audio/mp4",
      modifiedTime: "2026-12-11T10:09:30.000Z", // 30s ago -> excluded
    },
    {
      id: "file-newer",
      name: "meeting-2.mp3",
      mimeType: "audio/mpeg",
      modifiedTime: "2026-12-11T10:05:00.000Z",
    },
    {
      id: "file-oldest",
      name: "meeting-1.wav",
      mimeType: "audio/wav",
      modifiedTime: "2026-12-11T10:01:00.000Z",
    },
    {
      id: "file-trashed",
      name: "old-deleted.mp3",
      mimeType: "audio/mpeg",
      modifiedTime: "2026-12-11T08:00:00.000Z",
      trashed: true,
    },
  ];

  const result = selectNextInboxAudioFile(files, { nowMs, cooldownSeconds: 60 });
  assert.equal(result.selected?.id, "file-oldest");
  assert.equal(result.eligibleCount, 2);
});

test("evaluateDuplicateAndClaim detects MD5 duplicates (different fileId), fileId fallback, and new claims with Drive move params", () => {
  const folders = {
    inbox: "folder-inbox",
    processing: "folder-processing",
    processed: "folder-processed",
  };

  const outputs = [
    {
      id: "out-1",
      name: "2026-12-11_weekly.md",
      webViewLink: "https://drive.google.com/file/d/out-1/view",
      appProperties: {
        sourceMd5: "abc123def456",
        sourceFileId: "orig-file-1",
      },
    },
    {
      id: "out-no-props",
      name: "legacy.md",
    },
  ];

  // 1. Same MD5 re-uploaded with a different fileId -> SKIP_DUPLICATE (inbox -> processed)
  const md5Dup = evaluateDuplicateAndClaim(
    { id: "reupload-file-2", name: "weekly-copy.mp3", md5Checksum: "ABC123DEF456" },
    outputs,
    folders,
  );
  assert.equal(md5Dup.decision, "SKIP_DUPLICATE");
  assert.equal(md5Dup.reason, "MATCHED_MD5");
  assert.equal(md5Dup.matchedOutput?.id, "out-1");
  assert.equal(md5Dup.moveRequest.method, "PATCH");
  assert.equal(
    md5Dup.moveRequest.url,
    "https://www.googleapis.com/drive/v3/files/reupload-file-2",
  );
  assert.equal(md5Dup.moveRequest.query.removeParents, "folder-inbox");
  assert.equal(md5Dup.moveRequest.query.addParents, "folder-processed");

  // 2. Missing md5Checksum falls back to sourceFileId -> SKIP_DUPLICATE (inbox -> processed)
  const fileIdDup = evaluateDuplicateAndClaim(
    { id: "orig-file-1", name: "weekly.mp3" },
    outputs,
    folders,
  );
  assert.equal(fileIdDup.decision, "SKIP_DUPLICATE");
  assert.equal(fileIdDup.reason, "MATCHED_FILE_ID");
  assert.equal(fileIdDup.matchedOutput?.id, "out-1");
  assert.equal(fileIdDup.moveRequest.query.addParents, "folder-processed");

  // 3. Brand new file -> CLAIM_NEW (inbox -> processing)
  const claim = evaluateDuplicateAndClaim(
    { id: "new-file-9", name: "new-meeting.m4a", md5Checksum: "999888777" },
    outputs,
    folders,
  );
  assert.equal(claim.decision, "CLAIM_NEW");
  assert.equal(claim.reason, "NEW_FILE");
  assert.equal(claim.matchedOutput, null);
  assert.equal(claim.moveRequest.url, "https://www.googleapis.com/drive/v3/files/new-file-9");
  assert.equal(claim.moveRequest.query.removeParents, "folder-inbox");
  assert.equal(claim.moveRequest.query.addParents, "folder-processing");

  // 4. Empty outputs -> CLAIM_NEW
  const emptyOutputsClaim = evaluateDuplicateAndClaim(
    { id: "first-file", name: "first.mp3", md5Checksum: "111" },
    [],
    folders,
  );
  assert.equal(emptyOutputsClaim.decision, "CLAIM_NEW");
});

test("buildDriveMoveRequest rejects missing required identifiers", () => {
  assert.throws(() => buildDriveMoveRequest("", "from", "to"), /fileId/);
  assert.throws(() => buildDriveMoveRequest("file-1", "", "to"), /fromFolderId/);
  assert.throws(() => buildDriveMoveRequest("file-1", "from", ""), /toFolderId/);
});

test("buildDriveListOutputsRequest filters directly by appProperties(sourceMd5/sourceFileId) when targetFile is provided", () => {
  const filtered = buildDriveListOutputsRequest("out-folder-1", {
    targetFile: { id: "file'123", md5Checksum: "ABCDEF123456" },
  });
  assert.equal(filtered.method, "GET");
  assert.equal(filtered.query.pageSize, 20);
  assert.ok(filtered.query.q.includes("'out-folder-1' in parents and trashed = false"));
  assert.ok(
    filtered.query.q.includes("appProperties has { key='sourceMd5' and value='abcdef123456' }"),
  );
  assert.ok(
    filtered.query.q.includes("appProperties has { key='sourceFileId' and value='file\\'123' }"),
  );

  // Fallback when md5Checksum is absent: queries by sourceFileId only
  const idOnly = buildDriveListOutputsRequest("out-folder-1", {
    targetFile: { id: "file-only-1" },
  });
  assert.ok(!idOnly.query.q.includes("sourceMd5"));
  assert.ok(
    idOnly.query.q.includes("appProperties has { key='sourceFileId' and value='file-only-1' }"),
  );

  // Backward-compatible unfiltered call
  const legacy = buildDriveListOutputsRequest("out-folder-1", 200);
  assert.equal(legacy.query.q, "'out-folder-1' in parents and trashed = false");
  assert.equal(legacy.query.pageSize, 200);
});

test("buildDriveListInboxRequest excludes folders, requests nextPageToken, and supports pageToken pagination", () => {
  const firstPage = buildDriveListInboxRequest("inbox-1");
  assert.equal(firstPage.method, "GET");
  assert.ok(firstPage.query.q.includes("'inbox-1' in parents and trashed = false"));
  assert.ok(firstPage.query.q.includes("mimeType != 'application/vnd.google-apps.folder'"));
  assert.ok(firstPage.query.fields.includes("nextPageToken"));
  assert.equal("pageToken" in firstPage.query, false);

  const nextPage = buildDriveListInboxRequest("inbox-1", { pageSize: 50, pageToken: "tok_page_2" });
  assert.equal(nextPage.query.pageToken, "tok_page_2");
  assert.equal(nextPage.query.pageSize, 50);
});
