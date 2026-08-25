import assert from "node:assert/strict";
import test from "node:test";

import { LangGraphAiWorkflow } from "../src/infrastructure/llm/langgraph-ai-workflow.js";
import { FALLBACK_RESPONSE_MESSAGE, MAX_RESPONSE_RETRIES } from "../src/modules/ai/graph/domain/constants/workflow.constants.js";
import type {
  AiLanguageModel,
  IntentAnalysisResult,
  ParameterExtractionInput,
  ResponseGenerationInput,
  ToolCandidateSummary
} from "../src/modules/ai/graph/domain/ports/language-model.js";
import type { ToolExecutionPort } from "../src/modules/ai/graph/domain/ports/tool-execution.js";
import type { ToolSearchPort } from "../src/modules/ai/graph/domain/ports/tool-search.js";
import type { AiWorkflowInput } from "../src/modules/ai/graph/domain/ports/ai-workflow.js";
import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolExecutionResult } from "../src/modules/ai/tools/domain/ports/tool-executor.js";
import type { ToolSearchFilter } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import type { ExecuteToolInput } from "../src/modules/ai/tools/usecase/execute-tool.usecase.js";

const baseInput: AiWorkflowInput = {
  userMessage: "What is my order status?",
  conversationId: "conv-1",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1",
  conversationContext: []
};

const tool: Tool = {
  toolId: "tool-1",
  toolName: "getLowStockProducts",
  description: "Returns all products below minimum stock",
  endpoint: "/products/low-stock",
  method: "GET",
  parameters: [{ name: "sku", in: "path", required: true, type: "string" }],
  keywords: ["stock", "inventory"],
  applicationId: "app-1"
};

type LanguageModelOverrides = {
  analyzeIntent?: (input: { userMessage: string }) => Promise<IntentAnalysisResult>;
  selectTool?: (input: { userMessage: string; candidates: ToolCandidateSummary[] }) => Promise<string | null>;
  extractParameters?: (input: ParameterExtractionInput) => Promise<Record<string, unknown>>;
  generateResponse?: (input: ResponseGenerationInput) => Promise<string>;
};

const fakeLanguageModel = (overrides: LanguageModelOverrides = {}): AiLanguageModel & { generateResponseCalls: ResponseGenerationInput[] } => {
  const generateResponseCalls: ResponseGenerationInput[] = [];

  return {
    generateResponseCalls,
    analyzeIntent: overrides.analyzeIntent ?? (async () => "NO_TOOL"),
    selectTool: overrides.selectTool ?? (async () => null),
    extractParameters: overrides.extractParameters ?? (async () => ({})),
    generateResponse: async (input) => {
      generateResponseCalls.push(input);
      return overrides.generateResponse ? overrides.generateResponse(input) : "Default response.";
    }
  };
};

const fakeToolSearch = (tools: Tool[]): ToolSearchPort & { calls: Array<{ applicationId: string; filter: ToolSearchFilter }> } => {
  const calls: Array<{ applicationId: string; filter: ToolSearchFilter }> = [];

  return {
    calls,
    execute: async (applicationId, filter) => {
      calls.push({ applicationId, filter });
      return tools;
    }
  };
};

const fakeToolExecution = (
  result: ToolExecutionResult = { success: true, statusCode: 200, data: { items: [] }, attempts: 1 }
): ToolExecutionPort & { calls: ExecuteToolInput[] } => {
  const calls: ExecuteToolInput[] = [];

  return {
    calls,
    execute: async (input) => {
      calls.push(input);
      return result;
    }
  };
};

test("NO_TOOL intent skips tool search entirely and returns the generated response", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "NO_TOOL",
    generateResponse: async () => "General answer, no tool needed."
  });
  const toolSearch = fakeToolSearch([tool]);
  const workflow = new LangGraphAiWorkflow(languageModel, toolSearch, fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.equal(result.intent, "NO_TOOL");
  assert.deepEqual(result.selectedTools, []);
  assert.equal(result.finalResponse, "General answer, no tool needed.");
  assert.equal(result.errors.length, 0);
  assert.equal(toolSearch.calls.length, 0);
});

test("SINGLE_TOOL happy path: searches the Tool Registry, selects, extracts params, executes the tool, and populates toolResults", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "SINGLE_TOOL",
    selectTool: async (input) => {
      assert.equal(input.candidates.length, 1);
      assert.equal(input.candidates[0]!.toolId, "tool-1");
      return "tool-1";
    },
    extractParameters: async (input) => {
      assert.deepEqual(input.parameters, tool.parameters);
      return { sku: "ABC-123" };
    },
    generateResponse: async (input) => {
      assert.equal(input.selectedTool?.toolId, "tool-1");
      assert.deepEqual(input.missingParameters, []);
      assert.deepEqual(input.toolResults, { items: [{ sku: "ABC-123", quantity: 4 }] });
      assert.equal(input.toolExecutionFailed, false);
      return "Here is the stock information you asked for.";
    }
  });
  const toolSearch = fakeToolSearch([tool]);
  const toolExecution = fakeToolExecution({
    success: true,
    statusCode: 200,
    data: { items: [{ sku: "ABC-123", quantity: 4 }] },
    attempts: 1
  });
  const workflow = new LangGraphAiWorkflow(languageModel, toolSearch, toolExecution);

  const result = await workflow.run({ ...baseInput, userMessage: "check stock for ABC-123" });

  assert.equal(result.intent, "SINGLE_TOOL");
  assert.deepEqual(result.selectedTools, [tool]);
  assert.deepEqual(result.toolParameters, { sku: "ABC-123" });
  assert.deepEqual(result.missingParameters, []);
  assert.deepEqual(result.toolResults, { items: [{ sku: "ABC-123", quantity: 4 }] });
  assert.equal(result.toolExecutionFailed, false);
  assert.equal(result.finalResponse, "Here is the stock information you asked for.");
  assert.equal(result.errors.length, 0);

  assert.deepEqual(toolExecution.calls, [
    { companyId: "company-1", applicationId: "app-1", toolId: "tool-1", parameters: { sku: "ABC-123" } }
  ]);
});

test("does not guess a missing required parameter — asks instead of executing", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "SINGLE_TOOL",
    selectTool: async () => "tool-1",
    extractParameters: async () => ({}),
    generateResponse: async (input) => {
      assert.deepEqual(input.missingParameters, ["sku"]);
      return "Which SKU would you like me to check?";
    }
  });
  const toolExecution = fakeToolExecution();
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([tool]), toolExecution);

  const result = await workflow.run(baseInput);

  assert.deepEqual(result.missingParameters, ["sku"]);
  assert.deepEqual(result.toolParameters, {});
  assert.equal(result.finalResponse, "Which SKU would you like me to check?");
  assert.equal(toolExecution.calls.length, 0);
  assert.equal(result.toolResults, null);
});

test("a failed tool execution still answers the user, flagged as failed and with no results", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "SINGLE_TOOL",
    selectTool: async () => "tool-1",
    extractParameters: async () => ({ sku: "ABC-123" }),
    generateResponse: async (input) => {
      assert.equal(input.toolExecutionFailed, true);
      assert.equal(input.toolResults, null);
      return "I couldn't retrieve that information right now — please try again shortly.";
    }
  });
  const toolExecution = fakeToolExecution({
    success: false,
    statusCode: 503,
    message: "The application API responded with HTTP 503.",
    attempts: 3
  });
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([tool]), toolExecution);

  const result = await workflow.run(baseInput);

  assert.equal(result.toolExecutionFailed, true);
  assert.equal(result.toolResults, null);
  assert.equal(result.finalResponse, "I couldn't retrieve that information right now — please try again shortly.");
  assert.ok(result.errors.some((error) => error.step === "toolExecution"));
});

test("an unexpected tool-executor exception is contained and does not abort the workflow", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "SINGLE_TOOL",
    selectTool: async () => "tool-1",
    extractParameters: async () => ({ sku: "ABC-123" }),
    generateResponse: async () => "Something went wrong retrieving that, please try again."
  });
  const toolExecution: ToolExecutionPort = {
    execute: async () => {
      throw new Error("redis exploded");
    }
  };
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([tool]), toolExecution);

  const result = await workflow.run(baseInput);

  assert.equal(result.toolExecutionFailed, true);
  assert.equal(result.finalResponse, "Something went wrong retrieving that, please try again.");
  assert.deepEqual(
    result.errors.map((error) => error.step),
    ["toolExecution"]
  );
});

test("NO_TOOL intent never executes a tool", async () => {
  const toolExecution = fakeToolExecution();
  const workflow = new LangGraphAiWorkflow(fakeLanguageModel(), fakeToolSearch([tool]), toolExecution);

  const result = await workflow.run(baseInput);

  assert.equal(toolExecution.calls.length, 0);
  assert.equal(result.toolResults, null);
  assert.equal(result.toolExecutionFailed, false);
});

test("falls back to a toolless response when the Tool Registry has no candidates for the application", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "SINGLE_TOOL",
    generateResponse: async (input) => {
      assert.equal(input.selectedTool, null);
      return "I couldn't find a matching capability for that.";
    }
  });
  const toolSearch = fakeToolSearch([]);
  const workflow = new LangGraphAiWorkflow(languageModel, toolSearch, fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.deepEqual(result.selectedTools, []);
  assert.equal(result.finalResponse, "I couldn't find a matching capability for that.");
});

test("falls back to a toolless response when OpenAI selects none of the candidates", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "SINGLE_TOOL",
    selectTool: async () => null,
    generateResponse: async (input) => {
      assert.equal(input.selectedTool, null);
      return "None of the available tools fit that request.";
    }
  });
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([tool]), fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.deepEqual(result.selectedTools, []);
  assert.equal(result.finalResponse, "None of the available tools fit that request.");
});

test("intent analysis failure produces a graceful fallback response without calling tool search or response generation", async () => {
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => {
      throw new Error("OpenAI is unreachable");
    }
  });
  const toolSearch = fakeToolSearch([tool]);
  const workflow = new LangGraphAiWorkflow(languageModel, toolSearch, fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.equal(result.finalResponse, FALLBACK_RESPONSE_MESSAGE);
  assert.equal(toolSearch.calls.length, 0);
  assert.equal(languageModel.generateResponseCalls.length, 0);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0]!.step, "intentAnalysis");
});

test("retries an invalid generated response up to MAX_RESPONSE_RETRIES, then succeeds", async () => {
  let attempt = 0;
  const languageModel = fakeLanguageModel({
    generateResponse: async () => {
      attempt += 1;
      return attempt < 2 ? "" : "A valid response on the second attempt.";
    }
  });
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([]), fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.equal(result.finalResponse, "A valid response on the second attempt.");
  assert.equal(result.retryCount, 1);
  assert.equal(languageModel.generateResponseCalls.length, 2);
});

test("gives up after MAX_RESPONSE_RETRIES and returns the safe fallback message", async () => {
  const languageModel = fakeLanguageModel({
    generateResponse: async () => "" // always invalid (empty)
  });
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([]), fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.equal(result.finalResponse, FALLBACK_RESPONSE_MESSAGE);
  assert.equal(result.retryCount, MAX_RESPONSE_RETRIES);
  assert.equal(languageModel.generateResponseCalls.length, MAX_RESPONSE_RETRIES + 1);
  assert.ok(result.errors.some((error) => error.step === "responseValidation"));
});

test("retries when the generated response leaks the selected tool's internal endpoint", async () => {
  let attempt = 0;
  const languageModel = fakeLanguageModel({
    analyzeIntent: async () => "SINGLE_TOOL",
    selectTool: async () => "tool-1",
    extractParameters: async () => ({ sku: "ABC-123" }),
    generateResponse: async () => {
      attempt += 1;
      return attempt === 1 ? "I called /products/low-stock to get this." : "You have low stock on a few items.";
    }
  });
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([tool]), fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.equal(result.finalResponse, "You have low stock on a few items.");
  assert.equal(result.retryCount, 1);
});

test("preserves companyId, applicationId, and userId from the input through to the final state", async () => {
  const workflow = new LangGraphAiWorkflow(fakeLanguageModel(), fakeToolSearch([]), fakeToolExecution());

  const result = await workflow.run(baseInput);

  assert.equal(result.companyId, "company-1");
  assert.equal(result.applicationId, "app-1");
  assert.equal(result.userId, "user-1");
  assert.equal(result.userMessage, baseInput.userMessage);
});

test("conversation context is carried through the graph to response generation, unchanged", async () => {
  const languageModel = fakeLanguageModel();
  const workflow = new LangGraphAiWorkflow(languageModel, fakeToolSearch([]), fakeToolExecution());
  const conversationContext = [
    { senderType: "USER" as const, content: "How many orders last month?" },
    { senderType: "AI" as const, content: "Three." }
  ];

  const result = await workflow.run({ ...baseInput, conversationId: "conv-9", conversationContext });

  assert.deepEqual(languageModel.generateResponseCalls[0]?.conversationContext, conversationContext);
  // The graph never writes conversation state — persistence stays in the Chat service.
  assert.equal(result.conversationId, "conv-9");
  assert.deepEqual(result.conversationContext, conversationContext);
});
