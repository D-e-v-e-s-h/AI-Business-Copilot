import assert from "node:assert/strict";
import test from "node:test";

import type { OpenApiParameter } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ChatCompletionsClient } from "../src/infrastructure/llm/openai-language-model.js";
import { OpenAiLanguageModel } from "../src/infrastructure/llm/openai-language-model.js";

type CreateCall = Parameters<ChatCompletionsClient["chat"]["completions"]["create"]>[0];

const fakeClient = (content: string | null): ChatCompletionsClient & { calls: CreateCall[] } => {
  const calls: CreateCall[] = [];

  return {
    calls,
    chat: {
      completions: {
        create: async (params) => {
          calls.push(params);
          return { choices: [{ message: { content } }] };
        }
      }
    }
  };
};

const failingClient = (message: string): ChatCompletionsClient => ({
  chat: {
    completions: {
      create: async () => {
        throw new Error(message);
      }
    }
  }
});

test("analyzeIntent parses a valid NO_TOOL/SINGLE_TOOL response and uses the configured model", async () => {
  const client = fakeClient(JSON.stringify({ intent: "SINGLE_TOOL" }));
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  const result = await model.analyzeIntent({ userMessage: "What is my order status?" });

  assert.equal(result, "SINGLE_TOOL");
  assert.equal(client.calls[0]!.model, "gpt-4o-mini");
  assert.equal(client.calls[0]!.response_format?.type, "json_object");
});

test("analyzeIntent throws when OpenAI returns an unrecognized intent", async () => {
  const client = fakeClient(JSON.stringify({ intent: "MULTI_TOOL" }));
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  await assert.rejects(() => model.analyzeIntent({ userMessage: "hi" }));
});

test("analyzeIntent throws when OpenAI returns invalid JSON", async () => {
  const client = fakeClient("not json");
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  await assert.rejects(() => model.analyzeIntent({ userMessage: "hi" }));
});

test("analyzeIntent throws when OpenAI returns an empty response", async () => {
  const client = fakeClient(null);
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  await assert.rejects(() => model.analyzeIntent({ userMessage: "hi" }));
});

test("analyzeIntent propagates the underlying client failure", async () => {
  const model = new OpenAiLanguageModel(failingClient("network down"), "gpt-4o-mini");

  await assert.rejects(() => model.analyzeIntent({ userMessage: "hi" }), /network down/);
});

test("selectTool returns the chosen toolId", async () => {
  const client = fakeClient(JSON.stringify({ toolId: "tool-1" }));
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  const result = await model.selectTool({
    userMessage: "check stock",
    candidates: [{ toolId: "tool-1", toolName: "getLowStockProducts", description: "desc", keywords: ["stock"] }]
  });

  assert.equal(result, "tool-1");
});

test("selectTool returns null when none of the candidates fit", async () => {
  const client = fakeClient(JSON.stringify({ toolId: null }));
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  const result = await model.selectTool({ userMessage: "hello", candidates: [] });

  assert.equal(result, null);
});

test("extractParameters returns the extracted parameter map", async () => {
  const client = fakeClient(JSON.stringify({ sku: "ABC-123" }));
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");
  const parameters: OpenApiParameter[] = [{ name: "sku", in: "path", required: true, type: "string" }];

  const result = await model.extractParameters({ userMessage: "check sku ABC-123", parameters });

  assert.deepEqual(result, { sku: "ABC-123" });
});

test("generateResponse returns the trimmed text content without requesting JSON mode", async () => {
  const client = fakeClient("  You have 3 low-stock products.  ");
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  const result = await model.generateResponse({
    userMessage: "check stock",
    conversationContext: [],
    intent: "NO_TOOL",
    selectedTool: null,
    toolParameters: {},
    missingParameters: [],
    toolResults: null,
    toolExecutionFailed: false
  });

  assert.equal(result, "You have 3 low-stock products.");
  assert.equal(client.calls[0]!.response_format, undefined);
});

test("generateResponse passes the executed tool result to OpenAI without leaking the endpoint or credentials", async () => {
  const client = fakeClient("You have 2 items below minimum stock.");
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  await model.generateResponse({
    userMessage: "check stock",
    conversationContext: [],
    intent: "SINGLE_TOOL",
    selectedTool: {
      toolId: "tool-1",
      toolName: "getLowStockProducts",
      description: "Returns all products below minimum stock",
      endpoint: "/products/low-stock",
      method: "GET",
      parameters: [],
      keywords: [],
      applicationId: "app-1"
    },
    toolParameters: {},
    missingParameters: [],
    toolResults: { items: [{ sku: "ABC-123" }, { sku: "XYZ-9" }] },
    toolExecutionFailed: false
  });

  const payload = JSON.parse(client.calls[0]!.messages[1]!.content) as Record<string, unknown>;

  assert.deepEqual(payload.toolResults, { items: [{ sku: "ABC-123" }, { sku: "XYZ-9" }] });
  assert.equal(payload.toolExecutionFailed, false);
  assert.deepEqual(payload.selectedTool, {
    toolName: "getLowStockProducts",
    description: "Returns all products below minimum stock"
  });
});

test("generateResponse throws when OpenAI returns an empty response", async () => {
  const client = fakeClient("   ");
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  await assert.rejects(() =>
    model.generateResponse({
      userMessage: "hi",
      conversationContext: [],
      intent: "NO_TOOL",
      selectedTool: null,
      toolParameters: {},
      missingParameters: [],
      toolResults: null,
      toolExecutionFailed: false
    })
  );
});

test("generateResponse forwards the conversation context so the model can resolve references", async () => {
  const client = fakeClient("Three, same as last month.");
  const model = new OpenAiLanguageModel(client, "gpt-4o-mini");

  await model.generateResponse({
    userMessage: "And this month?",
    conversationContext: [
      { senderType: "USER", content: "How many orders last month?" },
      { senderType: "AI", content: "Three." }
    ],
    intent: "NO_TOOL",
    selectedTool: null,
    toolParameters: {},
    missingParameters: [],
    toolResults: null,
    toolExecutionFailed: false
  });

  const payload = JSON.parse(client.calls[0]!.messages[1]!.content) as Record<string, unknown>;

  assert.deepEqual(payload.conversationContext, [
    { senderType: "USER", content: "How many orders last month?" },
    { senderType: "AI", content: "Three." }
  ]);
});
