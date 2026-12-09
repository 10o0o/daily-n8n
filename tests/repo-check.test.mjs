import test from "node:test";
import assert from "node:assert/strict";
import { detectHardcodedSecret, validateWorkflowJson } from "../scripts/lib/repo-check.mjs";

test("detectHardcodedSecret catches common API keys and ignores n8n env expressions", () => {
  assert.equal(detectHardcodedSecret("Bearer {{ $env.OPENAI_API_KEY }}"), null);
  assert.equal(detectHardcodedSecret("={{ $json.token }}"), null);
  assert.ok(detectHardcodedSecret("sk-proj-1234567890abcdefghij123456"));
  assert.ok(detectHardcodedSecret("ghp_1234567890abcdefghijklmnop"));
});

test("validateWorkflowJson passes a clean normalized workflow", () => {
  const wf = {
    name: "Sample Pipeline",
    active: false,
    nodes: [
      {
        name: "Webhook",
        type: "n8n-nodes-base.webhook",
        parameters: { path: "sample" },
      },
      {
        name: "Call API",
        type: "n8n-nodes-base.httpRequest",
        parameters: {
          headerParameters: {
            parameters: [{ name: "Authorization", value: "Bearer {{ $env.API_TOKEN }}" }],
          },
        },
        credentials: {
          httpHeaderAuth: { name: "Shared Auth" },
        },
      },
    ],
    connections: {
      Webhook: {
        main: [[{ node: "Call API", type: "main", index: 0 }]],
      },
    },
    settings: {},
  };

  assert.deepEqual(validateWorkflowJson(wf, "workflows/sample.json"), []);
});

test("validateWorkflowJson catches volatile fields, credential IDs, broken connections, and redacted secrets", () => {
  const leakedKey = "sk-proj-9999999999secretvalue999999";
  const wf = {
    id: "42",
    name: "Broken Workflow",
    active: false,
    nodes: [
      {
        name: "Start",
        parameters: { apiKey: leakedKey },
        credentials: {
          openAiApi: { id: "local-7", name: "OpenAI" },
        },
      },
    ],
    connections: {
      Start: {
        main: [[{ node: "Missing Target", type: "main", index: 0 }]],
      },
    },
    settings: {},
  };

  const errors = validateWorkflowJson(wf, "workflows/broken.json");
  assert.equal(errors.length, 4);
  assert.ok(errors.some((e) => e.includes('volatile field "id"')));
  assert.ok(errors.some((e) => e.includes('environment-specific "id"')));
  assert.ok(errors.some((e) => e.includes('unknown target node "Missing Target"')));
  const secretErr = errors.find((e) => e.includes("Potential hardcoded secret"));
  assert.ok(secretErr);
  assert.equal(secretErr.includes(leakedKey), false);
});
