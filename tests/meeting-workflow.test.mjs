import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildMeetingWorkflow, WORKFLOW_NAME, WORKFLOW_FILENAME } from "../scripts/build-meeting-workflow.mjs";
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

  // Verify error outputs from post-claim processing nodes wire into Collect Failure Context
  const criticalGuardedNodes = [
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

  // 1. Config node honors MEETING_* overrides
  const configOut = runN8nCodeNode(byName.get("Config"), {
    env: {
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
