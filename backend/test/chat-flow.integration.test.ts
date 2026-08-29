import assert from "node:assert/strict";
import test from "node:test";

import express from "express";

import { AesGcmCredentialsCipher } from "../src/infrastructure/crypto/credentials-cipher.js";
import { FirestoreConversationRepository } from "../src/infrastructure/firestore/repository/conversation.repository.js";
import { FirestoreIntegrationRepository } from "../src/infrastructure/firestore/repository/integration.repository.js";
import { FirestoreMessageRepository } from "../src/infrastructure/firestore/repository/message.repository.js";
import { HttpToolExecutor } from "../src/infrastructure/api-client/http-tool-executor.js";
import { LangGraphAiWorkflow } from "../src/infrastructure/llm/langgraph-ai-workflow.js";
import { RedisToolRegistryRepository } from "../src/infrastructure/redis/tool-registry.repository.js";
import { RunAiWorkflowUseCase } from "../src/modules/ai/graph/usecase/run-ai-workflow.usecase.js";
import type {
  AiLanguageModel,
  ResponseGenerationInput
} from "../src/modules/ai/graph/domain/ports/language-model.js";
import { ExecuteToolUseCase } from "../src/modules/ai/tools/usecase/execute-tool.usecase.js";
import { RegisterToolsUseCase } from "../src/modules/ai/tools/usecase/register-tools.usecase.js";
import { SearchToolsUseCase } from "../src/modules/ai/tools/usecase/search-tools.usecase.js";
import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import { sendChatMessageController } from "../src/modules/chat/controller/chat.controller.js";
import { applicationIdParamsSchema } from "../src/modules/chat/dto/application-id.params.js";
import { sendMessageRequestSchema } from "../src/modules/chat/dto/send-message.request.js";
import { SendChatMessageUseCase } from "../src/modules/chat/usecase/send-chat-message.usecase.js";
import { GetIntegrationUseCase } from "../src/modules/integrations/usecase/get-integration.usecase.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { anIntegration, aTool, createToken, testEncryptionKey, testJwtSecret } from "./helpers/fixtures.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { CustomerApi, request, type CustomerApiHandler } from "./helpers/http.js";
import { FakeRedis } from "./helpers/redis.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

/**
 * Milestone 17 — Chat flow across every real module boundary:
 *
 *   HTTP → SendChatMessageUseCase → GetIntegrationUseCase (M8)
 *        → RunAiWorkflowUseCase → LangGraphAiWorkflow (real StateGraph)
 *        → SearchToolsUseCase → RedisToolRegistryRepository (M10)
 *        → ExecuteToolUseCase (M14) → HttpToolExecutor → Main Application API
 *        → response generation → response validation → final response
 *
 * Every component above is the real one. Only the outermost edges are stood in
 * for, and each for a reason that is not "the code under test":
 *   - AiLanguageModel — OpenAI cannot be called from a test; a scripted fake
 *     lets each test drive the workflow down a chosen branch deterministically.
 *   - Redis / Firestore — in-memory fakes behind the repositories' own narrow
 *     structural interfaces (the tool registry and the integration store are
 *     still the real repository implementations).
 *   - The customer API — a real local HTTP server, so the outbound request,
 *     its headers and its retries genuinely happen.
 *
 * The existing suite tests each of these seams with fakes on *both* sides; what
 * these tests prove is that the real pieces fit together.
 */

const alwaysAllow: PermissionChecker = { execute: async () => true };

type ScriptedModel = AiLanguageModel & {
  responseInputs: ResponseGenerationInput[];
  extractionCount: number;
};

const scriptedLanguageModel = (script: Partial<AiLanguageModel> = {}): ScriptedModel => {
  const responseInputs: ResponseGenerationInput[] = [];
  const state = { extractionCount: 0 };

  return {
    responseInputs,
    get extractionCount() {
      return state.extractionCount;
    },
    analyzeIntent: script.analyzeIntent ?? (async () => "NO_TOOL"),
    selectTool: script.selectTool ?? (async ({ candidates }) => candidates[0]?.toolId ?? null),
    extractParameters:
      script.extractParameters ??
      (async () => {
        state.extractionCount += 1;
        return {};
      }),
    generateResponse: async (input) => {
      responseInputs.push(input);

      if (script.generateResponse) {
        return script.generateResponse(input);
      }

      return input.toolResults
        ? `Here is what I found: ${JSON.stringify(input.toolResults)}`
        : "I can help with that.";
    }
  };
};

type Harness = {
  languageModel?: Partial<AiLanguageModel>;
  tools?: Array<ReturnType<typeof aTool>>;
  /** Tools registered under a *different* application, for isolation tests. */
  foreignTools?: { applicationId: string; tools: Array<ReturnType<typeof aTool>> };
  integrationOverrides?: Parameters<typeof anIntegration>[0];
  customerApi?: CustomerApiHandler;
};

const buildChatApp = async (harness: Harness = {}) => {
  const firestore = new FakeFirestore();
  const redis = new FakeRedis();

  const customerApi = new CustomerApi(
    harness.customerApi ?? (() => ({ status: 200, body: [{ sku: "BOLT-1", quantity: 2 }] }))
  );
  await customerApi.start();

  // Real M8 stack, including genuine AES-256-GCM credential encryption at rest.
  const integrationRepository = new FirestoreIntegrationRepository(
    firestore,
    new AesGcmCredentialsCipher(testEncryptionKey)
  );
  await integrationRepository.create(
    anIntegration({ baseApiUrl: `${customerApi.baseUrl}/api`, ...harness.integrationOverrides })
  );

  // Real M10 Tool Registry, populated through its own use case.
  const toolRegistry = new RedisToolRegistryRepository(redis);
  const registerTools = new RegisterToolsUseCase(toolRegistry);
  await registerTools.execute("app-1", harness.tools ?? [aTool()]);

  if (harness.foreignTools) {
    await registerTools.execute(harness.foreignTools.applicationId, harness.foreignTools.tools);
  }

  const getIntegration = new GetIntegrationUseCase(integrationRepository);
  const languageModel = scriptedLanguageModel(harness.languageModel);

  // Real M14 execution and real M11 workflow, wired exactly as the composition
  // root wires them.
  const executeTool = new ExecuteToolUseCase(toolRegistry, getIntegration, new HttpToolExecutor(loopbackRequester));
  const workflow = new LangGraphAiWorkflow(languageModel, new SearchToolsUseCase(toolRegistry), executeTool);

  // Real M19 persistence over the same in-memory Firestore the integrations
  // repository uses, so a chat turn writes conversations/messages exactly as it
  // would in production.
  const conversationRepository = new FirestoreConversationRepository(firestore);
  const messageRepository = new FirestoreMessageRepository(firestore);
  const sendChatMessage = new SendChatMessageUseCase(
    getIntegration,
    new RunAiWorkflowUseCase(workflow),
    conversationRepository,
    messageRepository
  );

  const app = express();
  app.use(express.json());
  app.post(
    "/api/chat/applications/:applicationId/messages",
    authenticateJwt({ verificationKey: testJwtSecret }),
    requirePermission("chat:conversation:create", { checkPermission: alwaysAllow }),
    validateRequest({ params: applicationIdParamsSchema, body: sendMessageRequestSchema }),
    sendChatMessageController(sendChatMessage)
  );
  app.use(errorMiddleware);

  return { app, customerApi, languageModel, firestore, redis, conversationRepository, messageRepository };
};

const ask = async (
  app: express.Express,
  message: string,
  options: { applicationId?: string; claims?: Record<string, unknown>; conversationId?: string } = {}
) =>
  request(app, `/api/chat/applications/${options.applicationId ?? "app-1"}/messages`, {
    method: "POST",
    token: await createToken(options.claims ?? { userId: "user-1", companyId: "company-1", role: "Employee" }),
    body: { message, ...(options.conversationId ? { conversationId: options.conversationId } : {}) }
  });

test("NO_TOOL: answers from the language model without touching the registry or the customer API", async () => {
  const { app, customerApi, languageModel } = await buildChatApp({
    languageModel: {
      analyzeIntent: async () => "NO_TOOL",
      generateResponse: async () => "I can answer that directly."
    }
  });

  try {
    const response = await ask(app, "What can you do?");

    assert.equal(response.status, 200);
    assert.equal(response.json.success, true);
    assert.equal(response.json.message, "Message sent successfully");
    assert.equal(response.json.data.message, "I can answer that directly.");
    assert.ok(response.json.data.conversationId, "the created conversation's id is returned");
    assert.ok(response.json.data.messageId, "the persisted AI message's id is returned");
    assert.equal(customerApi.received.length, 0, "no tool should have been executed");
    assert.equal(languageModel.responseInputs[0]?.intent, "NO_TOOL");
    assert.equal(languageModel.responseInputs[0]?.selectedTool, null);
  } finally {
    await customerApi.stop();
  }
});

test("SINGLE_TOOL: searches the registry, executes the tool against the customer API, and answers from the result", async () => {
  const { app, customerApi, languageModel } = await buildChatApp({
    languageModel: { analyzeIntent: async () => "SINGLE_TOOL" },
    customerApi: () => ({ status: 200, body: [{ sku: "BOLT-1", quantity: 2 }] })
  });

  try {
    const response = await ask(app, "Which products are low in stock?");

    assert.equal(response.status, 200);
    assert.match(response.json.data.message, /BOLT-1/);

    // The real outbound call happened, against the integration's baseApiUrl,
    // authenticated with the integration's stored credentials.
    assert.equal(customerApi.received.length, 1);
    assert.equal(customerApi.received[0].method, "GET");
    assert.equal(customerApi.received[0].url, "/api/products/low-stock");
    assert.equal(customerApi.received[0].headers.authorization, "Bearer super-secret-integration-token");

    // The tool result reached response generation; the failure flag did not.
    assert.deepEqual(languageModel.responseInputs[0]?.toolResults, [{ sku: "BOLT-1", quantity: 2 }]);
    assert.equal(languageModel.responseInputs[0]?.toolExecutionFailed, false);
  } finally {
    await customerApi.stop();
  }
});

test("the user's JWT is never forwarded to the customer API", async () => {
  const { app, customerApi } = await buildChatApp({
    languageModel: { analyzeIntent: async () => "SINGLE_TOOL" }
  });

  try {
    await ask(app, "Which products are low in stock?");

    const forwarded = JSON.stringify(customerApi.received[0]?.headers ?? {});
    assert.equal(forwarded.includes("eyJ"), false, "a JWT must not appear in the outbound headers");
    assert.equal(customerApi.received[0].headers.authorization, "Bearer super-secret-integration-token");
  } finally {
    await customerApi.stop();
  }
});

test("missing required parameters: asks the user instead of guessing, and never calls the customer API", async () => {
  const { app, customerApi, languageModel } = await buildChatApp({
    tools: [aTool({ parameters: [{ name: "sku", in: "path", required: true, type: "string" }] })],
    languageModel: {
      analyzeIntent: async () => "SINGLE_TOOL",
      // The model finds nothing usable in the message — Chapter 8 forbids guessing.
      extractParameters: async () => ({}),
      generateResponse: async (input) =>
        input.missingParameters.length > 0
          ? `Which product? I still need: ${input.missingParameters.join(", ")}.`
          : "unexpected"
    }
  });

  try {
    const response = await ask(app, "Is it low in stock?");

    assert.equal(response.status, 200);
    assert.match(response.json.data.message, /I still need: sku/);
    assert.equal(customerApi.received.length, 0, "a tool must never run with a guessed parameter");
    assert.deepEqual(languageModel.responseInputs[0]?.missingParameters, ["sku"]);
    assert.equal(languageModel.responseInputs[0]?.toolResults, null);
  } finally {
    await customerApi.stop();
  }
});

test("a tool belonging to another application is never found or executed", async () => {
  const { app, customerApi } = await buildChatApp({
    // This application owns no tools; another one owns a perfectly matching tool.
    tools: [],
    foreignTools: {
      applicationId: "app-2",
      tools: [aTool({ toolId: "tool-foreign", applicationId: "app-2" })]
    },
    languageModel: {
      analyzeIntent: async () => "SINGLE_TOOL",
      generateResponse: async (input) => {
        assert.equal(input.selectedTool, null, "no tool from another application may be selected");
        return "I could not find a way to answer that.";
      }
    }
  });

  try {
    const response = await ask(app, "Which products are low in stock?");

    assert.equal(response.status, 200);
    assert.equal(response.json.data.message, "I could not find a way to answer that.");
    assert.equal(customerApi.received.length, 0);
  } finally {
    await customerApi.stop();
  }
});

test("a failing customer API is retried within the frozen budget and still produces an answer", async () => {
  const { app, customerApi, languageModel } = await buildChatApp({
    languageModel: {
      analyzeIntent: async () => "SINGLE_TOOL",
      generateResponse: async (input) =>
        input.toolExecutionFailed ? "I could not reach that system just now." : "unexpected"
    },
    // 503 is on the frozen retry list: 1 attempt + MAX_RETRIES(2) = 3 total.
    customerApi: () => ({ status: 503, body: { error: "unavailable" } })
  });

  try {
    const response = await ask(app, "Which products are low in stock?");

    assert.equal(response.status, 200, "a failed tool call must not fail the HTTP request");
    assert.equal(response.json.data.message, "I could not reach that system just now.");
    assert.equal(customerApi.received.length, 3, "bounded at 3 attempts, no infinite retry");
    assert.equal(languageModel.responseInputs[0]?.toolExecutionFailed, true);
    // Only the boolean reaches the model — never the status code or body.
    assert.equal(languageModel.responseInputs[0]?.toolResults, null);
  } finally {
    await customerApi.stop();
  }
});

test("a 404 from the customer API stops immediately without retrying", async () => {
  const { app, customerApi } = await buildChatApp({
    languageModel: {
      analyzeIntent: async () => "SINGLE_TOOL",
      generateResponse: async () => "I could not find that."
    },
    customerApi: () => ({ status: 404, body: { error: "not found" } })
  });

  try {
    await ask(app, "Which products are low in stock?");

    assert.equal(customerApi.received.length, 1, "404 is a stopping status, not a retryable one");
  } finally {
    await customerApi.stop();
  }
});

test("tenant isolation: another company's token cannot reach this application at all", async () => {
  const { app, customerApi, languageModel } = await buildChatApp({
    languageModel: { analyzeIntent: async () => "SINGLE_TOOL" }
  });

  try {
    const response = await ask(app, "Which products are low in stock?", {
      claims: { userId: "intruder", companyId: "company-2", role: "Admin" }
    });

    assert.equal(response.status, 404);
    assert.deepEqual(response.json.error, { code: "NOT_FOUND" });
    assert.equal(languageModel.responseInputs.length, 0, "the workflow must not run for a foreign tenant");
    assert.equal(customerApi.received.length, 0);
  } finally {
    await customerApi.stop();
  }
});

test("an inactive integration is never called, and the user still gets an answer", async () => {
  const { app, customerApi } = await buildChatApp({
    integrationOverrides: { status: "INACTIVE" },
    languageModel: {
      analyzeIntent: async () => "SINGLE_TOOL",
      generateResponse: async (input) => (input.toolExecutionFailed ? "That system is unavailable." : "unexpected")
    }
  });

  try {
    const response = await ask(app, "Which products are low in stock?");

    assert.equal(response.status, 200);
    assert.equal(response.json.data.message, "That system is unavailable.");
    assert.equal(customerApi.received.length, 0);
  } finally {
    await customerApi.stop();
  }
});

test("internal detail never reaches the user: a leaked endpoint is rejected and regenerated", async () => {
  let attempt = 0;

  const { app, customerApi } = await buildChatApp({
    languageModel: {
      analyzeIntent: async () => "SINGLE_TOOL",
      generateResponse: async () => {
        attempt += 1;
        // First answer leaks the tool's endpoint; response validation must
        // reject it and the graph must retry rather than return it.
        return attempt === 1 ? "I called /products/low-stock for you." : "Two products are low in stock.";
      }
    }
  });

  try {
    const response = await ask(app, "Which products are low in stock?");

    assert.equal(response.status, 200);
    assert.equal(response.json.data.message, "Two products are low in stock.");
    assert.equal(attempt, 2, "the invalid response should have been regenerated once");
    assert.doesNotMatch(response.json.data.message, /low-stock|tool-|super-secret/);
  } finally {
    await customerApi.stop();
  }
});

test("credentials are encrypted at rest and never appear in the HTTP response", async () => {
  const { app, customerApi, firestore } = await buildChatApp({
    languageModel: { analyzeIntent: async () => "SINGLE_TOOL" }
  });

  try {
    const response = await ask(app, "Which products are low in stock?");
    const stored = JSON.stringify(firestore.documents("integrations"));

    assert.equal(stored.includes("super-secret-integration-token"), false, "credentials must be encrypted at rest");
    assert.equal(response.body.includes("super-secret-integration-token"), false);
  } finally {
    await customerApi.stop();
  }
});
