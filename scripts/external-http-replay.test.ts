import assert from "node:assert/strict";
import test from "node:test";
import { AnthropicAIService } from "../backend/dist/features/ai/services/anthropic-ai-service.js";
import {
  createExternalHttpReplay,
  type ExternalHttpCapture,
} from "../frontend/src/features/core/tests/external-http-replay.ts";

test("raw replay reaches the real provider parser and normalized answer", async (context) => {
  const capture: ExternalHttpCapture = {
    provenance: {
      source: "Synthetic adapter contract case, not captured provider evidence",
      provider: "Anthropic",
      capturedAt: "2026-11-22T00:00:00Z",
      redactions: ["request.headers.x-api-key"],
    },
    request: {
      method: "POST",
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "x-api-key": "[REDACTED]",
        "content-type": "application/json",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "contract-model",
        max_tokens: 100,
        system: "Extract the title",
        messages: [
          { role: "user", content: [{ type: "text", text: "A note" }] },
        ],
        output_config: {
          format: { type: "json_schema", schema: { type: "object" } },
        },
      }),
    },
    outcome: {
      type: "response",
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "contract-model",
        content: [{ type: "text", text: '{"title":"A note"}' }],
        usage: { input_tokens: 7, output_tokens: 5 },
      }),
    },
  };
  const replay = createExternalHttpReplay([capture]);
  context.mock.method(globalThis, "fetch", replay.fetch);
  const service = new AnthropicAIService({
    apiKey: "test-only-placeholder",
    baseUrl: "https://api.anthropic.com",
    models: { extraction: "contract-model" },
  });
  const answer = await service.generate({
    purpose: "adapter replay contract",
    role: "extraction",
    system: "Extract the title",
    content: [{ type: "text", text: "A note" }],
    schema: { type: "object" },
    maxTokens: 100,
  });
  assert.deepEqual(answer, {
    output: { title: "A note" },
    model: "contract-model",
    inputTokens: 7,
    outputTokens: 5,
  });
  replay.assertExhausted();
});
