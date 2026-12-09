import test from "node:test";
import assert from "node:assert/strict";
import {
  buildApiPayload,
  diffWorkflows,
  normalizeWorkflowForGit,
  parseCredentialMetadataRows,
  resolveCredentialsForTarget,
  slugifyWorkflowName,
} from "../scripts/lib/n8n-sync.mjs";

test("normalizeWorkflowForGit strips volatile fields and credential IDs while keeping webhookId", () => {
  const raw = {
    id: "99",
    name: "  아침 브리핑  ",
    active: true,
    createdAt: "2026-12-08T00:00:00.000Z",
    updatedAt: "2026-12-08T01:00:00.000Z",
    versionId: "abc-123",
    triggerCount: 42,
    nodes: [
      {
        id: "node-1",
        name: "Webhook",
        type: "n8n-nodes-base.webhook",
        webhookId: "fixed-webhook-uuid",
        credentials: {
          telegramApi: { id: "local-cred-7", name: "My Telegram" },
        },
      },
    ],
    connections: { Webhook: { main: [[]] } },
    settings: { timezone: "Asia/Seoul" },
  };

  const norm = normalizeWorkflowForGit(raw);

  assert.equal(norm.name, "아침 브리핑");
  assert.equal(norm.active, true);
  assert.equal("id" in norm, false);
  assert.equal("updatedAt" in norm, false);
  assert.equal("versionId" in norm, false);
  assert.equal(norm.nodes[0].webhookId, "fixed-webhook-uuid");
  assert.deepEqual(norm.nodes[0].credentials, {
    telegramApi: { name: "My Telegram" },
  });
});

test("slugifyWorkflowName supports Korean and sanitizes unsafe characters", () => {
  assert.equal(slugifyWorkflowName("아침 브리핑: 날씨/일정"), "아침-브리핑-날씨일정.json");
  assert.equal(slugifyWorkflowName("  Daily   Backup  "), "Daily-Backup.json");
});

test("resolveCredentialsForTarget maps credential IDs by type+name and reports missing ones", () => {
  const workflow = normalizeWorkflowForGit({
    name: "Notify",
    active: true,
    nodes: [
      {
        name: "Send Telegram",
        credentials: {
          telegramApi: { id: "old", name: "My Telegram" },
        },
      },
      {
        name: "Create Notion Page",
        credentials: {
          notionApi: { id: "old2", name: "Personal Notion" },
        },
      },
    ],
    connections: {},
    settings: {},
  });

  const targetCreds = [
    { id: "prod-101", name: "My Telegram", type: "telegramApi" },
  ];

  const { workflow: mapped, missing } = resolveCredentialsForTarget(workflow, targetCreds);

  assert.deepEqual(mapped.nodes[0].credentials.telegramApi, {
    id: "prod-101",
    name: "My Telegram",
  });
  assert.equal(missing.length, 1);
  assert.equal(missing[0].credName, "Personal Notion");
  assert.equal(missing[0].credType, "notionApi");
});

test("diffWorkflows detects create, update, unchanged (ignoring cred IDs/timestamps), and remoteOnly", () => {
  const local = [
    {
      name: "Same Workflow",
      active: true,
      nodes: [
        {
          name: "Bot",
          credentials: { telegramApi: { name: "My Bot" } },
        },
      ],
      connections: {},
      settings: {},
    },
    {
      name: "Changed Workflow",
      active: true,
      nodes: [{ name: "Step 1" }, { name: "Step 2" }],
      connections: {},
      settings: {},
    },
    {
      name: "New Workflow",
      active: false,
      nodes: [{ name: "Manual" }],
      connections: {},
      settings: {},
    },
  ];

  const remote = [
    {
      id: "1",
      name: "Same Workflow",
      active: true,
      updatedAt: "2026-12-08T10:00:00Z",
      nodes: [
        {
          name: "Bot",
          credentials: { telegramApi: { id: "prod-55", name: "My Bot" } },
        },
      ],
      connections: {},
      settings: {},
    },
    {
      id: "2",
      name: "Changed Workflow",
      active: false,
      nodes: [{ name: "Step 1" }],
      connections: {},
      settings: {},
    },
    {
      id: "3",
      name: "Remote Only Experiment",
      active: true,
      nodes: [],
      connections: {},
      settings: {},
    },
  ];

  const diff = diffWorkflows(local, remote);

  assert.deepEqual(diff.unchanged.map((x) => x.name), ["Same Workflow"]);
  assert.deepEqual(diff.create.map((x) => x.name), ["New Workflow"]);
  assert.equal(diff.update.length, 1);
  assert.equal(diff.update[0].name, "Changed Workflow");
  assert.deepEqual(diff.update[0].changedFields, ["nodes", "active"]);
  assert.deepEqual(diff.remoteOnly.map((x) => x.name), ["Remote Only Experiment"]);
});

test("buildApiPayload strips read-only active and id fields", () => {
  const payload = buildApiPayload({
    id: "12",
    name: "Test",
    active: true,
    nodes: [],
    connections: {},
    settings: {},
  });

  assert.deepEqual(Object.keys(payload).sort(), ["connections", "name", "nodes", "settings"]);
});

test("parseCredentialMetadataRows parses tab-separated rows cleanly", () => {
  const parsed = parseCredentialMetadataRows("1\tMy Bot\ttelegramApi\n2\tGoogle\tgoogleOAuth2Api\n");
  assert.deepEqual(parsed, [
    { id: "1", name: "My Bot", type: "telegramApi" },
    { id: "2", name: "Google", type: "googleOAuth2Api" },
  ]);
});
