import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildMeetingWorkflow,
  parseCliArgs,
  WORKFLOW_NAME,
  WORKFLOW_FILENAME,
} from "../scripts/build-meeting-workflow.mjs";
import { canonicalize, normalizeWorkflowForGit, resolveCredentialsForTarget } from "../scripts/lib/n8n-sync.mjs";
import { validateWorkflowJson } from "../scripts/lib/repo-check.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const WORKFLOW_PATH = path.join(PROJECT_ROOT, "workflows", WORKFLOW_FILENAME);

function loadWorkflowFile() {
  assert.equal(fs.existsSync(WORKFLOW_PATH), true, `Expected generated workflow at ${WORKFLOW_PATH}`);
  return JSON.parse(fs.readFileSync(WORKFLOW_PATH, "utf8"));
}

function getReachableNodes(workflow, startNodeName) {
  const visited = new Set();
  const queue = [startNodeName];
  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    const outputs = workflow.connections?.[current]?.main ?? [];
    for (const branch of outputs) {
      if (!Array.isArray(branch)) continue;
      for (const link of branch) {
        if (link?.node && !visited.has(link.node)) {
          queue.push(link.node);
        }
      }
    }
  }
  return visited;
}

function runN8nCodeNode(node, { inputJson = {}, inputBinary = undefined, env = {}, nodeOutputs = {} } = {}) {
  const jsCode = node?.parameters?.jsCode;
  assert.equal(typeof jsCode, "string", `Node "${node?.name}" must contain jsCode`);

  const item = inputBinary !== undefined ? { json: inputJson, binary: inputBinary } : { json: inputJson };
  const $input = {
    first: () => item,
    all: () => [item],
    item,
  };
  const $ = (name) => {
    if (!(name in nodeOutputs)) {
      throw new Error(`Node "${name}" has not been executed`);
    }
    const raw = nodeOutputs[name];
    const items = Array.isArray(raw) ? raw : [raw];
    const normalized = items.map((entry) =>
      entry && typeof entry === "object" && "json" in entry ? entry : { json: entry },
    );
    return {
      first: () => normalized[0],
      last: () => normalized[normalized.length - 1],
      all: () => normalized,
    };
  };

  const fn = new Function("$input", "$env", "$", jsCode);
  return fn($input, env, $);
}

test("buildMeetingWorkflow is deterministic and matches workflows/02-meeting-transcribe-summarize.json", () => {
  const generatedA = buildMeetingWorkflow();
  const generatedB = buildMeetingWorkflow();
  const onDisk = loadWorkflowFile();

  assert.equal(generatedA.name, WORKFLOW_NAME);
  assert.equal(WORKFLOW_FILENAME, "02-meeting-transcribe-summarize.json");
  assert.deepEqual(canonicalize(generatedA), canonicalize(generatedB));
  assert.deepEqual(canonicalize(onDisk), canonicalize(generatedA));
  assert.deepEqual(canonicalize(normalizeWorkflowForGit(onDisk)), canonicalize(onDisk));
});

test("workflow satisfies GitOps hygiene, active: false, settings, and name-only credentials", () => {
  const wf = loadWorkflowFile();

  assert.deepEqual(validateWorkflowJson(wf, `workflows/${WORKFLOW_FILENAME}`), []);
  assert.equal(wf.active, false);
  assert.deepEqual(wf.settings, {
    executionOrder: "v1",
    binaryMode: "separate",
    saveDataSuccessExecution: "none",
    saveDataErrorExecution: "all",
  });

  const targetCredentials = [
    { id: "cred-drive-1", name: "Google Drive account", type: "googleDriveOAuth2Api" },
    { id: "cred-gemini-1", name: "Gemini API Key", type: "httpHeaderAuth" },
    { id: "cred-discord-1", name: "Discord Webhook account", type: "discordWebhookApi" },
  ];

  const { workflow: resolved, missing } = resolveCredentialsForTarget(wf, targetCredentials);
  assert.deepEqual(missing, []);

  const usedCredRefs = new Set();
  for (const node of wf.nodes) {
    if (!node.credentials) continue;
    for (const [credType, ref] of Object.entries(node.credentials)) {
      assert.equal("id" in ref, false, `Node "${node.name}" must not contain credential id`);
      usedCredRefs.add(`${credType}:${ref.name}`);
    }
  }
  assert.equal(usedCredRefs.has("googleDriveOAuth2Api:Google Drive account"), true);
  assert.equal(usedCredRefs.has("httpHeaderAuth:Gemini API Key"), true);
  assert.equal(usedCredRefs.has("discordWebhookApi:Discord Webhook account"), true);

  // Resolved copy should receive mapped IDs for every credentialed node
  const resolvedDriveNode = resolved.nodes.find((n) => n.credentials?.googleDriveOAuth2Api);
  assert.equal(resolvedDriveNode.credentials.googleDriveOAuth2Api.id, "cred-drive-1");
});

test("workflow graph wires full pipeline, triggers, cleanup nodes, and failure isolation path", () => {
  const wf = loadWorkflowFile();
  const byName = new Map(wf.nodes.map((n) => [n.name, n]));

  // Triggers: 5-minute Schedule Trigger + Manual Trigger
  const scheduleNode = byName.get("Schedule Trigger");
  assert.ok(scheduleNode, "Schedule Trigger node is required");
  assert.equal(scheduleNode.type, "n8n-nodes-base.scheduleTrigger");
  assert.equal(scheduleNode.parameters?.rule?.interval?.[0]?.field, "minutes");
  assert.equal(scheduleNode.parameters?.rule?.interval?.[0]?.minutesInterval, 5);

  const manualNode = byName.get("Manual Trigger");
  assert.ok(manualNode, "Manual Trigger node is required");
  assert.equal(manualNode.type, "n8n-nodes-base.manualTrigger");

  // Reachability from both triggers
  const reachableFromSchedule = getReachableNodes(wf, "Schedule Trigger");
  const reachableFromManual = getReachableNodes(wf, "Manual Trigger");

  const requiredPipelineNodes = [
    "Config",
    "List Inbox Files",
    "Select Next Inbox Audio",
    "If More Inbox Pages",
    "List Outputs Files",
    "Check Duplicate & Plan Claim",
    "Move Duplicate to Processed",
    "Discord Duplicate Alert",
    "Claim File to Processing",
    "Download Audio from Drive",
    "Gemini Files Upload Start",
    "Gemini Files Upload Finalize",
    "Poll Gemini File State",
    "Step 1 Start Interaction",
    "Step 1 Poll Interaction",
    "Step 1 Delete Interaction",
    "Advance Step 1 Window",
    "Find Masking Rules File",
    "Download Masking Rules",
    "Apply Privacy Masking",
    "Step 2 Start Interaction",
    "Step 2 Poll Interaction",
    "Step 2 Delete Interaction",
    "Render Unified Markdown",
    "Upload Markdown to Outputs",
    "Move Source to Processed",
    "Delete Gemini File (Success)",
    "Discord Completed Alert",
    "Collect Failure Context",
    "Move Source to Failed",
    "Cancel Active Interaction (Failure)",
    "Delete Active Interaction (Failure)",
    "Delete Gemini File (Failure)",
    "Discord Failed Alert",
  ];

  for (const name of requiredPipelineNodes) {
    assert.equal(byName.has(name), true, `Missing required node "${name}"`);
    assert.equal(reachableFromSchedule.has(name), true, `Node "${name}" not reachable from Schedule Trigger`);
    assert.equal(reachableFromManual.has(name), true, `Node "${name}" not reachable from Manual Trigger`);
  }

  // Verify error outputs from claim/duplicate moves and post-claim processing nodes wire into Collect Failure Context
  const criticalGuardedNodes = [
    "Move Duplicate to Processed",
    "Claim File to Processing",
    "Download Audio from Drive",
    "Gemini Files Upload Start",
    "Gemini Files Upload Finalize",
    "Step 1 Start Interaction",
    "Step 1 Poll Interaction",
    "Apply Privacy Masking",
    "Step 2 Start Interaction",
    "Step 2 Poll Interaction",
    "Upload Markdown to Outputs",
  ];
  for (const name of criticalGuardedNodes) {
    const node = byName.get(name);
    assert.equal(node.onError, "continueErrorOutput", `Node "${name}" must route errors via continueErrorOutput`);
    const errorLinks = wf.connections?.[name]?.main?.[1] ?? [];
    assert.equal(
      errorLinks.some((l) => l.node === "Collect Failure Context"),
      true,
      `Node "${name}" error branch must connect to Collect Failure Context`,
    );
  }

  // Verify Interactions API calls include Api-Revision: 2026-05-20
  for (const name of [
    "Step 1 Start Interaction",
    "Step 1 Poll Interaction",
    "Step 1 Delete Interaction",
    "Step 2 Start Interaction",
    "Step 2 Poll Interaction",
    "Step 2 Delete Interaction",
    "Cancel Active Interaction (Failure)",
    "Delete Active Interaction (Failure)",
  ]) {
    const node = byName.get(name);
    const headers = node?.parameters?.headerParameters?.parameters ?? [];
    assert.equal(
      headers.some((h) => h.name === "Api-Revision" && h.value === "2026-05-20"),
      true,
      `Node "${name}" must set Api-Revision: 2026-05-20`,
    );
  }
});

test("all Code nodes are self-contained JS without external imports and execute core contracts", () => {
  const wf = loadWorkflowFile();
  const codeNodes = wf.nodes.filter((n) => n.type === "n8n-nodes-base.code");
  assert.ok(codeNodes.length >= 10, "Expected modular Code nodes for meeting pipeline");

  for (const node of codeNodes) {
    const code = node.parameters?.jsCode;
    assert.equal(typeof code, "string", `Code node "${node.name}" missing jsCode`);
    assert.equal(/\bimport\s+[\s\S]*?\bfrom\b/.test(code), false, `Node "${node.name}" must not use ESM import`);
    assert.equal(/\brequire\s*\(/.test(code), false, `Node "${node.name}" must not call require()`);
    // Syntax compilation check
    assert.doesNotThrow(() => new Function("$input", "$env", "$", code), `Syntax error in Code node "${node.name}"`);
  }

  const byName = new Map(wf.nodes.map((n) => [n.name, n]));

  // 1. Config node requires MEETING_ROOT_FOLDER_ID and honors MEETING_* overrides
  assert.throws(() => runN8nCodeNode(byName.get("Config"), { env: {} }), /MEETING_ROOT_FOLDER_ID/);
  const configOut = runN8nCodeNode(byName.get("Config"), {
    env: {
      MEETING_ROOT_FOLDER_ID: "test-root-id",
      MEETING_INBOX_FOLDER_ID: "test-inbox-id",
      MEETING_OUTPUTS_FOLDER_ID: "test-outputs-id",
      MEETING_PROCESSED_FOLDER_ID: "test-processed-id",
      MEETING_COOLDOWN_SECONDS: "90",
      MEETING_TRANSCRIBE_MODEL: "gemini-4-hydrogen",
      MEETING_SUMMARY_MODEL: "gemini-4-neon",
    },
  });
  assert.equal(configOut[0].json.config.cooldownSeconds, 90);
  assert.equal(configOut[0].json.config.models.transcribe, "gemini-4-hydrogen");
  assert.equal(configOut[0].json.config.models.summary, "gemini-4-neon");

  // 2. Apply Privacy Masking masks PII, remaps real names, and excludes audio file_uri from Step 2 request
  const maskOut = runN8nCodeNode(byName.get("Apply Privacy Masking"), {
    inputJson: { data: JSON.stringify({ replacements: [{ from: "알파고객사", to: "[고객사_1]" }] }) },
    nodeOutputs: {
      "Check Masking Rules Found": { hasMaskingRulesFile: true },
      "Advance Step 1 Window": {
        config: configOut[0].json.config,
        folders: configOut[0].json.config.folders,
        targetFile: { id: "drv-1", name: "전략회의.mp3", md5Checksum: "abc123", webViewLink: "https://drive.google.com/file/d/drv-1/view" },
        geminiFile: { name: "files/secret-audio", uri: "https://generativelanguage.googleapis.com/v1beta/files/secret-audio", mimeType: "audio/mpeg" },
        startedAtMs: Date.now() - 5000,
        mergedTranscript: {
          segments: [
            {
              startSeconds: 0,
              start: "00:00",
              speaker: "김팀장",
              text: "알파고객사 담당자 010-1234-5678, hong@example.com 로 연락주세요.",
            },
          ],
          fallbackText: "",
        },
      },
    },
  });

  const masked = maskOut[0].json.maskedTranscript;
  const step2Req = maskOut[0].json.step2Request;
  assert.equal(masked.masking_applied, true);
  assert.equal(masked.segments[0].speaker, "화자 A");
  assert.equal(masked.text.includes("010-1234-5678"), false);
  assert.equal(masked.text.includes("hong@example.com"), false);
  assert.equal(masked.text.includes("알파고객사"), false);
  assert.equal(masked.text.includes("[PHONE]"), true);
  assert.equal(masked.text.includes("[EMAIL]"), true);
  assert.equal(masked.text.includes("[고객사_1]"), true);
  assert.equal(step2Req.body.model, "gemini-4-neon");
  assert.equal(step2Req.body.background, true);
  assert.equal(step2Req.body.generation_config.thinking_level, "medium");
  assert.equal(JSON.stringify(step2Req.body).includes("files/secret-audio"), false);
  assert.equal(step2Req.body.input.some((part) => part.type === "audio"), false);

  // 3. Build Discord Completed Payload excludes transcript & summary body
  const discordOut = runN8nCodeNode(byName.get("Build Discord Completed Payload"), {
    nodeOutputs: {
      "Render Unified Markdown": {
        fileName: "2026-12-11_전략회의.md",
        markdown: "SECRET_TRANSCRIPT_BODY_NEVER_LEAK",
        summaryResult: { summary_fallback: false, summary: { executive_summary: "SECRET_SUMMARY_BODY" } },
        maskedTranscript: masked,
        targetFile: { id: "drv-1", name: "전략회의.mp3" },
        startedAtMs: Date.now() - 65000,
      },
      "Upload Markdown to Outputs": {
        id: "out-99",
        name: "2026-12-11_전략회의.md",
        webViewLink: "https://drive.google.com/file/d/out-99/view",
      },
    },
  });
  const discordText = JSON.stringify(discordOut[0].json);
  assert.equal(discordText.includes("SECRET_TRANSCRIPT_BODY_NEVER_LEAK"), false);
  assert.equal(discordText.includes("SECRET_SUMMARY_BODY"), false);
  assert.equal(discordText.includes("2026-12-11_전략회의.md"), true);

  // 4. Render Unified Markdown builds multipart Drive payload with appProperties and cleanup URLs
  const renderOut = runN8nCodeNode(byName.get("Render Unified Markdown"), {
    nodeOutputs: {
      "Evaluate Step 2 Poll": {
        config: configOut[0].json.config,
        folders: {
          root: "r1",
          inbox: "i1",
          processing: "p1",
          outputs: "o1",
          processed: "d1",
          failed: "f1",
        },
        targetFile: { id: "drv-1", name: "전략회의.mp3", md5Checksum: "deadbeef" },
        geminiFile: { name: "files/audio-cleanup-1", uri: "https://generativelanguage.googleapis.com/v1beta/files/audio-cleanup-1" },
        startedAtMs: Date.now() - 10000,
        maskedTranscript: masked,
        summaryResult: {
          summary_fallback: false,
          summary: {
            title: "전략 회의",
            executive_summary: "핵심 요약입니다.",
            agenda_items: [],
            decisions: ["진행 확정"],
            action_items: [],
            open_issues: [],
            keywords: ["전략"],
          },
        },
      },
    },
  });
  const rendered = renderOut[0].json;
  assert.equal(rendered.appProperties.sourceFileId, "drv-1");
  assert.equal(rendered.appProperties.sourceMd5, "deadbeef");
  assert.equal(rendered.multipartBody.includes("text/markdown"), true);
  assert.equal(rendered.moveToProcessedRequest.query.removeParents, "p1");
  assert.equal(rendered.moveToProcessedRequest.query.addParents, "d1");
  assert.equal(rendered.geminiFileDeleteRequest.url.endsWith("/files/audio-cleanup-1"), true);

  // 5. Collect Failure Context & Build Discord Failed Payload plan full cleanup and mask PII in errors
  const failCtxOut = runN8nCodeNode(byName.get("Collect Failure Context"), {
    inputJson: { message: "STEP1_FAIL contact 010-9999-8888 failed@example.com" },
    nodeOutputs: {
      "Check Duplicate & Plan Claim": {
        targetFile: {
          id: "drv-fail-1",
          name: "실패회의.mp3",
          webViewLink: "https://drive.google.com/file/d/drv-fail-1/view",
        },
        folders: { processing: "p1", failed: "f1" },
        startedAtMs: Date.now() - 15000,
      },
      "Check Gemini File State": {
        geminiFile: { name: "files/orphan-audio-7" },
      },
      "Init Step 1 Poll": {
        activeInteractionId: "int-orphan-42",
        transcribeState: { collectedWindows: [] },
      },
    },
  });
  const failCtx = failCtxOut[0].json;
  assert.equal(failCtx.stage, "STEP1_TRANSCRIBE");
  assert.equal(failCtx.canMoveToFailed, true);
  assert.equal(failCtx.moveToFailedRequest.query.addParents, "f1");
  assert.equal(failCtx.hasActiveInteraction, true);
  assert.equal(failCtx.interactionCancelRequest.url.endsWith("/interactions/int-orphan-42/cancel"), true);
  assert.equal(failCtx.interactionDeleteRequest.url.endsWith("/interactions/int-orphan-42"), true);
  assert.equal(failCtx.hasGeminiFile, true);
  assert.equal(failCtx.geminiFileDeleteRequest.url.endsWith("/files/orphan-audio-7"), true);
  assert.equal(failCtx.errorCode.includes("010-9999-8888"), false);
  assert.equal(failCtx.errorCode.includes("failed@example.com"), false);

  const failDiscordOut = runN8nCodeNode(byName.get("Build Discord Failed Payload"), {
    nodeOutputs: {
      "Collect Failure Context": failCtx,
    },
  });
  const failDiscordJson = JSON.stringify(failDiscordOut[0].json);
  assert.equal(failDiscordJson.includes("010-9999-8888"), false);
  assert.equal(failDiscordJson.includes("failed@example.com"), false);
  assert.equal(failDiscordJson.includes("STEP1_TRANSCRIBE"), true);
});

test("Advance Step 1 Window discards truncated 1st-pass JSON fallback when starting windowed re-transcription", () => {
  const wf = loadWorkflowFile();
  const byName = new Map(wf.nodes.map((n) => [n.name, n]));
  const configOut = runN8nCodeNode(byName.get("Config"), {
    env: { MEETING_ROOT_FOLDER_ID: "r1" },
  });
  const config = configOut[0].json.config;
  const folders = {
    root: "r1",
    inbox: "i1",
    processing: "p1",
    outputs: "o1",
    processed: "d1",
    failed: "f1",
  };
  const targetFile = { id: "drv-long-1", name: "긴회의.mp3", mimeType: "audio/mpeg", md5Checksum: "aaa111" };
  const geminiFile = {
    name: "files/long-audio",
    uri: "https://generativelanguage.googleapis.com/v1beta/files/long-audio",
    mimeType: "audio/mpeg",
  };

  // Pass 1: incomplete interaction returning truncated JSON
  const truncatedJson =
    '{"reached_end":false,"segments":[{"start":"00:00","speaker":"화자 A","text":"중간에 잘린 JSON 발화';
  const evalPass1 = runN8nCodeNode(byName.get("Evaluate Step 1 Poll"), {
    inputJson: {
      id: "int-pass-1",
      status: "incomplete",
      steps: [{ type: "model_output", content: [{ type: "text", text: truncatedJson }] }],
    },
    nodeOutputs: {
      "Wait Step 1 Poll": {
        config,
        folders,
        targetFile,
        geminiFile,
        startedAtMs: Date.now() - 2000,
        startedAtIso: "2026-12-11T10:00:00.000Z",
        step1PollAttempt: 0,
        maxStep1PollAttempts: 120,
        transcribeState: {
          cursor: null,
          collectedWindows: [],
          fallbackTexts: [],
          previousSpeakers: [],
        },
      },
    },
  })[0].json;

  const advPass1 = runN8nCodeNode(byName.get("Advance Step 1 Window"), {
    nodeOutputs: { "Evaluate Step 1 Poll": evalPass1 },
  })[0].json;

  assert.equal(advPass1.hasMoreStep1Windows, true);
  assert.equal(advPass1.transcribeState.cursor.currentWindow.startSeconds, 0);
  assert.equal(
    advPass1.transcribeState.collectedWindows.length,
    0,
    "Truncated 1st-pass fallback JSON must not be pushed into collectedWindows",
  );

  // Window 0 (00:00~25:00): clean structured JSON
  const evalWin0 = runN8nCodeNode(byName.get("Evaluate Step 1 Poll"), {
    inputJson: {
      id: "int-win-0",
      status: "completed",
      steps: [
        {
          type: "model_output",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                reached_end: false,
                segments: [
                  { start: "00:05", speaker: "화자 A", text: "회의를 시작하겠습니다." },
                  { start: "24:40", speaker: "화자 B", text: "배포 일정은 다음 주 화요일로 맞춥니다." },
                ],
              }),
            },
          ],
        },
      ],
    },
    nodeOutputs: {
      "Wait Step 1 Poll": {
        ...advPass1,
        step1PollAttempt: 0,
        maxStep1PollAttempts: 120,
      },
    },
  })[0].json;

  const advWin0 = runN8nCodeNode(byName.get("Advance Step 1 Window"), {
    nodeOutputs: { "Evaluate Step 1 Poll": evalWin0 },
  })[0].json;

  assert.equal(advWin0.hasMoreStep1Windows, true);
  assert.equal(advWin0.transcribeState.cursor.currentWindow.startSeconds, 1470);

  // Window 1 (24:30~49:30): clean structured JSON overlapping 24:40 utterance
  const evalWin1 = runN8nCodeNode(byName.get("Evaluate Step 1 Poll"), {
    inputJson: {
      id: "int-win-1",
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
                  { start: "24:42", speaker: "화자 B", text: "배포 일정은 다음주 화요일로 맞춥니다." },
                  { start: "26:10", speaker: "화자 A", text: "네, 마무리하겠습니다." },
                ],
              }),
            },
          ],
        },
      ],
    },
    nodeOutputs: {
      "Wait Step 1 Poll": {
        ...advWin0,
        step1PollAttempt: 0,
        maxStep1PollAttempts: 120,
      },
    },
  })[0].json;

  const advWin1 = runN8nCodeNode(byName.get("Advance Step 1 Window"), {
    nodeOutputs: { "Evaluate Step 1 Poll": evalWin1 },
  })[0].json;

  assert.equal(advWin1.hasMoreStep1Windows, false);
  assert.equal(advWin1.mergedTranscript.duplicatesRemoved, 1);
  assert.equal(advWin1.mergedTranscript.segments.length, 3);
  assert.equal(advWin1.mergedTranscript.fallbackText, "");
  const allMergedText = advWin1.mergedTranscript.segments.map((s) => s.text).join("\n");
  assert.equal(allMergedText.includes('{"reached_end"'), false);
  assert.equal(allMergedText.includes("중간에 잘린 JSON"), false);
});

test("Select Next Inbox Audio uses appProperties MD5/fileId query and pre-claim move errors route cleanly to Discord without moving unclaimed files", () => {
  const wf = loadWorkflowFile();
  const byName = new Map(wf.nodes.map((n) => [n.name, n]));
  const config = runN8nCodeNode(byName.get("Config"), {
    env: {
      MEETING_ROOT_FOLDER_ID: "r1",
      MEETING_INBOX_FOLDER_ID: "i1",
      MEETING_OUTPUTS_FOLDER_ID: "o1",
      MEETING_PROCESSED_FOLDER_ID: "d1",
    },
  })[0].json.config;

  // 1. Select Next Inbox Audio builds direct appProperties duplicate lookup query (no 200-item ceiling)
  const selectOut = runN8nCodeNode(byName.get("Select Next Inbox Audio"), {
    inputJson: {
      files: [
        {
          id: "drv-audio-1",
          name: "회의.mp3",
          mimeType: "audio/mpeg",
          modifiedTime: "2026-12-11T00:00:00.000Z",
          md5Checksum: "DEADBEEF01",
        },
      ],
    },
    nodeOutputs: {
      "Merge Failed Folder": {
        config,
        folders: { ...config.folders, processing: "proc-1", failed: "fail-1" },
        startedAtMs: Date.now(),
        startedAtIso: "2026-12-11T10:00:00.000Z",
      },
    },
  })[0].json;

  assert.equal(selectOut.hasCandidate, true);
  assert.ok(
    selectOut.outputsListRequest.query.q.includes(
      "appProperties has { key='sourceMd5' and value='deadbeef01' }",
    ),
  );
  assert.ok(
    selectOut.outputsListRequest.query.q.includes(
      "appProperties has { key='sourceFileId' and value='drv-audio-1' }",
    ),
  );

  // 2. Claim File to Processing failure -> stage CLAIM_PROCESSING, canMoveToFailed=false (still in inbox)
  const claimFailCtx = runN8nCodeNode(byName.get("Collect Failure Context"), {
    inputJson: { message: "DRIVE_PATCH_403" },
    nodeOutputs: {
      "Check Duplicate & Plan Claim": {
        isDuplicate: false,
        targetFile: { id: "drv-audio-1", name: "회의.mp3" },
        folders: { inbox: "in-1", processing: "proc-1", failed: "fail-1" },
        startedAtMs: Date.now() - 1000,
      },
    },
  })[0].json;
  assert.equal(claimFailCtx.stage, "CLAIM_PROCESSING");
  assert.equal(claimFailCtx.canMoveToFailed, false);

  // 3. Move Duplicate to Processed failure -> stage MOVE_DUPLICATE, canMoveToFailed=false
  const dupFailCtx = runN8nCodeNode(byName.get("Collect Failure Context"), {
    inputJson: { message: "DRIVE_DUP_MOVE_500" },
    nodeOutputs: {
      "Check Duplicate & Plan Claim": {
        isDuplicate: true,
        targetFile: { id: "drv-audio-1", name: "회의.mp3" },
        folders: { inbox: "in-1", processing: "proc-1", failed: "fail-1" },
        startedAtMs: Date.now() - 1000,
      },
    },
  })[0].json;
  assert.equal(dupFailCtx.stage, "MOVE_DUPLICATE");
  assert.equal(dupFailCtx.canMoveToFailed, false);
});

test("build-meeting-workflow CLI handles --help and rejects unknown flags without modifying files", () => {
  assert.deepEqual(parseCliArgs([]), { mode: "write" });
  assert.deepEqual(parseCliArgs(["--check"]), { mode: "check" });
  assert.deepEqual(parseCliArgs(["--help"]), { mode: "help" });
  assert.deepEqual(parseCliArgs(["-h"]), { mode: "help" });
  assert.equal(parseCliArgs(["--unknown"]).mode, "error");
  assert.equal(parseCliArgs(["--check", "--help"]).mode, "error");

  const scriptPath = path.join(PROJECT_ROOT, "scripts", "build-meeting-workflow.mjs");
  const mtimeBefore = fs.statSync(WORKFLOW_PATH).mtimeMs;

  const helpOutput = execFileSync(process.execPath, [scriptPath, "--help"], { encoding: "utf8" });
  assert.ok(helpOutput.includes("--check"));
  assert.ok(helpOutput.includes("--help"));
  assert.equal(fs.statSync(WORKFLOW_PATH).mtimeMs, mtimeBefore, "--help must not write workflow file");

  let failedExitCode = 0;
  try {
    execFileSync(process.execPath, [scriptPath, "--bogus-flag"], { stdio: "pipe" });
  } catch (err) {
    failedExitCode = err.status;
  }
  assert.notEqual(failedExitCode, 0, "Unknown CLI option must exit non-zero");
  assert.equal(fs.statSync(WORKFLOW_PATH).mtimeMs, mtimeBefore, "Unknown CLI option must not write workflow file");
});

test("Select Next Inbox Audio paginates via nextPageToken when page 1 has only unsupported files and Check Duplicate reads page 2 result", () => {
  const wf = loadWorkflowFile();
  const byName = new Map(wf.nodes.map((n) => [n.name, n]));
  const config = runN8nCodeNode(byName.get("Config"), {
    env: {
      MEETING_ROOT_FOLDER_ID: "r1",
      MEETING_INBOX_FOLDER_ID: "i1",
      MEETING_OUTPUTS_FOLDER_ID: "o1",
      MEETING_PROCESSED_FOLDER_ID: "d1",
    },
  })[0].json.config;
  const mergeFailedOut = {
    config,
    folders: { ...config.folders, processing: "proc-1", failed: "fail-1" },
    startedAtMs: Date.now(),
    startedAtIso: "2026-12-11T10:00:00.000Z",
    inboxPageCount: 0,
    maxInboxPages: 20,
    inboxListRequest: {
      url: "https://www.googleapis.com/drive/v3/files",
      query: { q: "initial", fields: "nextPageToken,files(id)", orderBy: "modifiedTime asc", pageSize: 50 },
    },
  };

  // Page 1: only unsupported files + nextPageToken
  const page1Out = runN8nCodeNode(byName.get("Select Next Inbox Audio"), {
    inputJson: {
      nextPageToken: "next_tok_2",
      files: [
        { id: "doc-1", name: "notes.pdf", mimeType: "application/pdf", modifiedTime: "2026-12-11T01:00:00.000Z" },
      ],
    },
    nodeOutputs: {
      "Merge Failed Folder": mergeFailedOut,
    },
  })[0].json;

  assert.equal(page1Out.hasCandidate, false);
  assert.equal(page1Out.hasMoreInboxPages, true);
  assert.equal(page1Out.inboxPageCount, 1);
  assert.equal(page1Out.inboxListRequest.query.pageToken, "next_tok_2");

  // Page 2: eligible audio found
  const page2Out = runN8nCodeNode(byName.get("Select Next Inbox Audio"), {
    inputJson: {
      files: [
        {
          id: "audio-p2",
          name: "page2-meeting.mp3",
          mimeType: "audio/mpeg",
          modifiedTime: "2026-12-11T02:00:00.000Z",
          md5Checksum: "ff00aa",
        },
      ],
    },
    nodeOutputs: {
      "Merge Failed Folder": mergeFailedOut,
      "Select Next Inbox Audio": [page1Out],
    },
  })[0].json;

  assert.equal(page2Out.hasCandidate, true);
  assert.equal(page2Out.hasMoreInboxPages, false);
  assert.equal(page2Out.targetFile.id, "audio-p2");

  // Check Duplicate & Plan Claim must read latest (page 2) candidate, not page 1 null
  const claimOut = runN8nCodeNode(byName.get("Check Duplicate & Plan Claim"), {
    inputJson: { files: [] },
    nodeOutputs: {
      "Select Next Inbox Audio": [page1Out, page2Out],
    },
  })[0].json;

  assert.equal(claimOut.isDuplicate, false);
  assert.equal(claimOut.targetFile.id, "audio-p2");
  assert.equal(claimOut.claimPlan.decision, "CLAIM_NEW");

  // Verify pagination loop connection: If More Inbox Pages true -> List Inbox Files
  const pageLoopLinks = wf.connections?.["If More Inbox Pages"]?.main?.[0] ?? [];
  assert.equal(
    pageLoopLinks.some((l) => l.node === "List Inbox Files"),
    true,
    "If More Inbox Pages true branch must loop back to List Inbox Files",
  );
});
