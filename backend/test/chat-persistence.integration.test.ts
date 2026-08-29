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
import { FALLBACK_RESPONSE_MESSAGE } from "../src/modules/ai/graph/domain/constants/workflow.constants.js";
import type { AiLanguageModel, ResponseGenerationInput } from "../src/modules/ai/graph/domain/ports/language-model.js";
import { RunAiWorkflowUseCase } from "../src/modules/ai/graph/usecase/run-ai-workflow.usecase.js";
import { ExecuteToolUseCase } from "../src/modules/ai/tools/usecase/execute-tool.usecase.js";
import { RegisterToolsUseCase } from "../src/modules/ai/tools/usecase/register-tools.usecase.js";
import { SearchToolsUseCase } from "../src/modules/ai/tools/usecase/search-tools.usecase.js";
import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import { sendChatMessageController } from "../src/modules/chat/controller/chat.controller.js";
import {
  archiveConversationController,
  deleteConversationController,
  getConversationController,
  listConversationsController,
  updateConversationController
} from "../src/modules/chat/conversation/controller/conversation.controller.js";
import { conversationIdParamsSchema } from "../src/modules/chat/conversation/dto/conversation-id.params.js";
import { listConversationsQuerySchema } from "../src/modules/chat/conversation/dto/list-conversations.query.js";
import { updateConversationRequestSchema } from "../src/modules/chat/conversation/dto/update-conversation.request.js";
import { ArchiveConversationUseCase } from "../src/modules/chat/conversation/usecase/archive-conversation.usecase.js";
import { DeleteConversationUseCase } from "../src/modules/chat/conversation/usecase/delete-conversation.usecase.js";
import { GetConversationUseCase } from "../src/modules/chat/conversation/usecase/get-conversation.usecase.js";
import { ListConversationsUseCase } from "../src/modules/chat/conversation/usecase/list-conversations.usecase.js";
import { UpdateConversationUseCase } from "../src/modules/chat/conversation/usecase/update-conversation.usecase.js";
import { AI_MESSAGE_FAILURE_CONTENT } from "../src/modules/chat/domain/constants/chat.constants.js";
import { applicationIdParamsSchema } from "../src/modules/chat/dto/application-id.params.js";
import { sendMessageRequestSchema } from "../src/modules/chat/dto/send-message.request.js";
import { getMessageController, listConversationMessagesController } from "../src/modules/chat/message/controller/message.controller.js";
import { listMessagesQuerySchema } from "../src/modules/chat/message/dto/list-messages.query.js";
import { messageIdParamsSchema } from "../src/modules/chat/message/dto/message-id.params.js";
import { GetMessageUseCase } from "../src/modules/chat/message/usecase/get-message.usecase.js";
import { ListConversationMessagesUseCase } from "../src/modules/chat/message/usecase/list-conversation-messages.usecase.js";
import { SendChatMessageUseCase } from "../src/modules/chat/usecase/send-chat-message.usecase.js";
import { GetIntegrationUseCase } from "../src/modules/integrations/usecase/get-integration.usecase.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { anIntegration, aTool, createToken, testEncryptionKey, testJwtSecret } from "./helpers/fixtures.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { CustomerApi, request } from "./helpers/http.js";
import { FakeRedis } from "./helpers/redis.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

/**
 * Milestone 19 — conversation and message persistence across every real module
 * boundary:
 *
 *   HTTP → SendChatMessageUseCase → GetIntegrationUseCase (M8)
 *        → FirestoreConversationRepository / FirestoreMessageRepository (M19)
 *        → RunAiWorkflowUseCase → LangGraphAiWorkflow (real StateGraph)
 *        → tool search/execution (M10/M14) → response generation
 *        → persisted AI message → conversation/message read APIs
 *
 * As in the Milestone 17 integration tests, only the outermost edges are stood
 * in for: a scripted AiLanguageModel (OpenAI cannot be called from a test), an
 * in-memory Firestore and Redis behind the repositories' own structural
 * interfaces, and a real local HTTP server for the customer API. Everything
 * between them — repositories, use cases, controllers, middleware, the graph —
 * is the production code.
 */

const alwaysAllow: PermissionChecker = { execute: async () => true };

type Harness = {
  languageModel?: Partial<AiLanguageModel>;
  /**
   * Replaces the LangGraph engine with one that throws. The real graph catches
   * node failures and degrades to the frozen fallback answer, so this is the
   * only way to reach the "the workflow itself failed" branch end to end.
   */
  failingWorkflow?: boolean;
};

const scriptedLanguageModel = (
  script: Partial<AiLanguageModel> = {}
): AiLanguageModel & { responseInputs: ResponseGenerationInput[] } => {
  const responseInputs: ResponseGenerationInput[] = [];

  return {
    responseInputs,
    analyzeIntent: script.analyzeIntent ?? (async () => "NO_TOOL"),
    selectTool: script.selectTool ?? (async ({ candidates }) => candidates[0]?.toolId ?? null),
    extractParameters: script.extractParameters ?? (async () => ({})),
    generateResponse: async (input) => {
      responseInputs.push(input);

      return script.generateResponse ? script.generateResponse(input) : "I can help with that.";
    }
  };
};

const buildChatApp = async (harness: Harness = {}) => {
  const firestore = new FakeFirestore();
  const redis = new FakeRedis();

  const customerApi = new CustomerApi(() => ({ status: 200, body: [{ sku: "BOLT-1", quantity: 2 }] }));
  await customerApi.start();

  const integrationRepository = new FirestoreIntegrationRepository(firestore, new AesGcmCredentialsCipher(testEncryptionKey));
  await integrationRepository.create(anIntegration({ baseApiUrl: `${customerApi.baseUrl}/api` }));
  await integrationRepository.create(
    anIntegration({ integrationId: "app-2", applicationName: "CRM", baseApiUrl: `${customerApi.baseUrl}/api` })
  );

  const toolRegistry = new RedisToolRegistryRepository(redis);
  await new RegisterToolsUseCase(toolRegistry).execute("app-1", [aTool()]);

  const getIntegration = new GetIntegrationUseCase(integrationRepository);
  const languageModel = scriptedLanguageModel(harness.languageModel);
  const executeTool = new ExecuteToolUseCase(toolRegistry, getIntegration, new HttpToolExecutor(loopbackRequester));
  const workflow = new LangGraphAiWorkflow(languageModel, new SearchToolsUseCase(toolRegistry), executeTool);

  const conversationRepository = new FirestoreConversationRepository(firestore);
  const messageRepository = new FirestoreMessageRepository(firestore);
  const getConversation = new GetConversationUseCase(conversationRepository);

  const sendChatMessage = new SendChatMessageUseCase(
    getIntegration,
    new RunAiWorkflowUseCase(
      harness.failingWorkflow
        ? {
            run: async () => {
              throw new Error("connect ECONNREFUSED 10.0.0.5:6379");
            }
          }
        : workflow
    ),
    conversationRepository,
    messageRepository
  );

  const app = express();
  app.use(express.json());
  app.use(authenticateJwt({ verificationKey: testJwtSecret }));

  app.post(
    "/api/chat/applications/:applicationId/messages",
    requirePermission("chat:conversation:create", { checkPermission: alwaysAllow }),
    validateRequest({ params: applicationIdParamsSchema, body: sendMessageRequestSchema }),
    sendChatMessageController(sendChatMessage)
  );
  app.get(
    "/api/chat/conversations",
    requirePermission("chat:conversation:view", { checkPermission: alwaysAllow }),
    validateRequest({ query: listConversationsQuerySchema }),
    listConversationsController(new ListConversationsUseCase(conversationRepository))
  );
  app.get(
    "/api/chat/conversations/:conversationId",
    requirePermission("chat:conversation:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: conversationIdParamsSchema }),
    getConversationController(getConversation)
  );
  app.get(
    "/api/chat/conversations/:conversationId/messages",
    requirePermission("chat:conversation:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: conversationIdParamsSchema, query: listMessagesQuerySchema }),
    listConversationMessagesController(new ListConversationMessagesUseCase(getConversation, messageRepository))
  );
  app.get(
    "/api/chat/messages/:messageId",
    requirePermission("chat:conversation:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: messageIdParamsSchema }),
    getMessageController(new GetMessageUseCase(getConversation, messageRepository))
  );
  app.patch(
    "/api/chat/conversations/:conversationId/archive",
    requirePermission("chat:conversation:update", { checkPermission: alwaysAllow }),
    validateRequest({ params: conversationIdParamsSchema }),
    archiveConversationController(new ArchiveConversationUseCase(getConversation, conversationRepository))
  );
  app.patch(
    "/api/chat/conversations/:conversationId",
    requirePermission("chat:conversation:update", { checkPermission: alwaysAllow }),
    validateRequest({ params: conversationIdParamsSchema, body: updateConversationRequestSchema }),
    updateConversationController(new UpdateConversationUseCase(getConversation, conversationRepository))
  );
  app.delete(
    "/api/chat/conversations/:conversationId",
    requirePermission("chat:conversation:delete", { checkPermission: alwaysAllow }),
    validateRequest({ params: conversationIdParamsSchema }),
    deleteConversationController(new DeleteConversationUseCase(getConversation, conversationRepository))
  );
  app.use(errorMiddleware);

  return { app, customerApi, languageModel, firestore };
};

const userOne = { userId: "user-1", companyId: "company-1", role: "Employee" };
const userTwo = { userId: "user-2", companyId: "company-1", role: "Employee" };

const ask = async (
  app: express.Express,
  message: string,
  options: { conversationId?: string; applicationId?: string; claims?: Record<string, unknown> } = {}
) =>
  request(app, `/api/chat/applications/${options.applicationId ?? "app-1"}/messages`, {
    method: "POST",
    token: await createToken(options.claims ?? userOne),
    body: { message, ...(options.conversationId ? { conversationId: options.conversationId } : {}) }
  });

const get = async (app: express.Express, path: string, claims: Record<string, unknown> = userOne) =>
  request(app, path, { token: await createToken(claims) });

test("a first message creates a conversation, stores both messages, and returns their ids", async () => {
  const { app, customerApi, firestore } = await buildChatApp({
    languageModel: { generateResponse: async () => "Two products are low in stock." }
  });

  try {
    const response = await ask(app, "Which products are low in stock?");

    assert.equal(response.status, 200);
    const { conversationId, messageId } = response.json.data;
    assert.ok(conversationId);
    assert.ok(messageId);

    assert.equal(firestore.count("conversations"), 1);
    assert.equal(firestore.count("messages"), 2);

    const conversation = await get(app, `/api/chat/conversations/${conversationId}`);
    assert.equal(conversation.status, 200);
    assert.equal(conversation.json.data.title, "Which products are low in stock?");
    assert.equal(conversation.json.data.status, "ACTIVE");
    assert.equal(conversation.json.data.applicationId, "app-1");

    const messages = await get(app, `/api/chat/conversations/${conversationId}/messages`);
    assert.equal(messages.json.pagination.total, 2);
    assert.deepEqual(
      messages.json.data.map((message: any) => [message.senderType, message.status, message.content]),
      [
        ["USER", "COMPLETED", "Which products are low in stock?"],
        ["AI", "COMPLETED", "Two products are low in stock."]
      ]
    );
    assert.equal(messages.json.data[1].messageId, messageId);
  } finally {
    await customerApi.stop();
  }
});

test("a second turn continues the same conversation and the model receives the prior history", async () => {
  const { app, customerApi, languageModel, firestore } = await buildChatApp({
    languageModel: { generateResponse: async () => "Three." }
  });

  try {
    const first = await ask(app, "How many orders are pending?");
    const conversationId = first.json.data.conversationId;

    const second = await ask(app, "And yesterday?", { conversationId });

    assert.equal(second.status, 200);
    assert.equal(second.json.data.conversationId, conversationId);
    assert.equal(firestore.count("conversations"), 1, "no second conversation may be created");

    // The second turn saw the first turn's two messages, oldest first, and not
    // its own question (which is passed separately as userMessage).
    assert.deepEqual(languageModel.responseInputs[0]?.conversationContext, []);
    assert.deepEqual(languageModel.responseInputs[1]?.conversationContext, [
      { senderType: "USER", content: "How many orders are pending?" },
      { senderType: "AI", content: "Three." }
    ]);
    assert.equal(languageModel.responseInputs[1]?.userMessage, "And yesterday?");

    const messages = await get(app, `/api/chat/conversations/${conversationId}/messages`);
    assert.equal(messages.json.pagination.total, 4);
    assert.deepEqual(
      messages.json.data.map((message: any) => message.senderType),
      ["USER", "AI", "USER", "AI"]
    );
  } finally {
    await customerApi.stop();
  }
});

test("message history is chronological across pages", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const first = await ask(app, "turn 1");
    const conversationId = first.json.data.conversationId;
    await ask(app, "turn 2", { conversationId });
    await ask(app, "turn 3", { conversationId });

    const page1 = await get(app, `/api/chat/conversations/${conversationId}/messages?page=1&limit=2`);
    const page2 = await get(app, `/api/chat/conversations/${conversationId}/messages?page=2&limit=2`);
    const page3 = await get(app, `/api/chat/conversations/${conversationId}/messages?page=3&limit=2`);

    assert.equal(page1.json.pagination.total, 6);
    assert.equal(page1.json.pagination.totalPages, 3);

    const contents = [...page1.json.data, ...page2.json.data, ...page3.json.data].map((message: any) => message.content);
    assert.equal(contents.length, 6);
    assert.deepEqual(contents.filter((content: string) => content.startsWith("turn")), ["turn 1", "turn 2", "turn 3"]);

    const timestamps = [...page1.json.data, ...page2.json.data, ...page3.json.data].map((message: any) => message.createdAt);
    assert.deepEqual(timestamps, [...timestamps].sort(), "history must be returned oldest first");
  } finally {
    await customerApi.stop();
  }
});

test("conversations are listed newest-activity-first and scoped to the calling user", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const older = await ask(app, "first question");
    const newer = await ask(app, "second question");
    await ask(app, "someone else's question", { claims: userTwo });

    const mine = await get(app, "/api/chat/conversations?applicationId=app-1");

    assert.equal(mine.json.pagination.total, 2, "another user's conversation must not appear");
    assert.deepEqual(
      mine.json.data.map((conversation: any) => conversation.conversationId),
      [newer.json.data.conversationId, older.json.data.conversationId]
    );

    const theirs = await get(app, "/api/chat/conversations?applicationId=app-1", userTwo);
    assert.equal(theirs.json.pagination.total, 1);
  } finally {
    await customerApi.stop();
  }
});

test("another user cannot read, continue, rename, archive, or delete a conversation", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const mine = await ask(app, "my private question");
    const conversationId = mine.json.data.conversationId;
    const messageId = mine.json.data.messageId;
    const token = await createToken(userTwo);

    const attempts = [
      await request(app, `/api/chat/conversations/${conversationId}`, { token }),
      await request(app, `/api/chat/conversations/${conversationId}/messages`, { token }),
      await request(app, `/api/chat/messages/${messageId}`, { token }),
      await request(app, `/api/chat/conversations/${conversationId}`, { method: "PATCH", token, body: { title: "Hijacked" } }),
      await request(app, `/api/chat/conversations/${conversationId}/archive`, { method: "PATCH", token }),
      await request(app, `/api/chat/conversations/${conversationId}`, { method: "DELETE", token }),
      await ask(app, "continue someone else's chat", { conversationId, claims: userTwo })
    ];

    for (const attempt of attempts) {
      assert.equal(attempt.status, 404, `expected 404, got ${attempt.status}`);
      assert.equal(attempt.json.error.code, "NOT_FOUND");
    }

    // The conversation is completely untouched.
    const stillMine = await get(app, `/api/chat/conversations/${conversationId}`);
    assert.equal(stillMine.json.data.title, "my private question");
    assert.equal(stillMine.json.data.status, "ACTIVE");
  } finally {
    await customerApi.stop();
  }
});

test("a conversation cannot be continued through a different application", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const mine = await ask(app, "inventory question");
    const conversationId = mine.json.data.conversationId;

    const crossApplication = await ask(app, "same conversation, other app", { conversationId, applicationId: "app-2" });

    assert.equal(crossApplication.status, 404);
    assert.equal(crossApplication.json.error.code, "NOT_FOUND");
  } finally {
    await customerApi.stop();
  }
});

test("another company's token cannot start or continue a conversation, and nothing is persisted", async () => {
  const { app, customerApi, firestore } = await buildChatApp();

  try {
    const response = await ask(app, "give me their data", {
      claims: { userId: "intruder", companyId: "company-2", role: "Admin" }
    });

    assert.equal(response.status, 404);
    assert.equal(firestore.count("conversations"), 0);
    assert.equal(firestore.count("messages"), 0);
  } finally {
    await customerApi.stop();
  }
});

test("renaming a conversation does not reorder the list", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const older = await ask(app, "first question");
    const newer = await ask(app, "second question");

    const renamed = await request(app, `/api/chat/conversations/${older.json.data.conversationId}`, {
      method: "PATCH",
      token: await createToken(userOne),
      body: { title: "Renamed" }
    });

    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.data.title, "Renamed");

    const list = await get(app, "/api/chat/conversations?applicationId=app-1");
    assert.deepEqual(
      list.json.data.map((conversation: any) => conversation.conversationId),
      [newer.json.data.conversationId, older.json.data.conversationId]
    );
  } finally {
    await customerApi.stop();
  }
});

test("an archived conversation stays readable but is closed to new messages", async () => {
  const { app, customerApi, firestore } = await buildChatApp();

  try {
    const created = await ask(app, "archive me later");
    const conversationId = created.json.data.conversationId;

    const archived = await request(app, `/api/chat/conversations/${conversationId}/archive`, {
      method: "PATCH",
      token: await createToken(userOne)
    });

    // Still fully readable: listable, openable, and its history intact.
    assert.equal(archived.json.data.status, "ARCHIVED");
    assert.equal((await get(app, `/api/chat/conversations/${conversationId}`)).json.data.status, "ARCHIVED");
    assert.equal((await get(app, `/api/chat/conversations/${conversationId}/messages`)).json.pagination.total, 2);
    assert.equal((await get(app, "/api/chat/conversations?applicationId=app-1")).json.pagination.total, 1);

    // But closed to new messages, and the attempt does not reactivate it.
    const continued = await ask(app, "one more", { conversationId });

    assert.equal(continued.status, 404);
    assert.equal(continued.json.error.code, "NOT_FOUND");
    assert.equal((await get(app, `/api/chat/conversations/${conversationId}`)).json.data.status, "ARCHIVED");
    assert.equal((await get(app, `/api/chat/conversations/${conversationId}/messages`)).json.pagination.total, 2);
    assert.equal(firestore.count("conversations"), 1, "no replacement conversation may be created");
    assert.equal(firestore.count("messages"), 2);
  } finally {
    await customerApi.stop();
  }
});

test("continuing an archived conversation is indistinguishable from continuing a missing one", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const created = await ask(app, "archive me");
    const conversationId = created.json.data.conversationId;
    await request(app, `/api/chat/conversations/${conversationId}/archive`, {
      method: "PATCH",
      token: await createToken(userOne)
    });

    const archived = await ask(app, "hello?", { conversationId });
    const missing = await ask(app, "hello?", { conversationId: "does-not-exist" });

    assert.equal(archived.status, missing.status);
    assert.deepEqual(archived.json, missing.json);
  } finally {
    await customerApi.stop();
  }
});

test("a soft-deleted conversation disappears from every read path but survives in Firestore", async () => {
  const { app, customerApi, firestore } = await buildChatApp();

  try {
    const created = await ask(app, "delete me");
    const { conversationId, messageId } = created.json.data;

    const deleted = await request(app, `/api/chat/conversations/${conversationId}`, {
      method: "DELETE",
      token: await createToken(userOne)
    });

    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.data.status, "DELETED");

    assert.equal((await get(app, `/api/chat/conversations/${conversationId}`)).status, 404);
    assert.equal((await get(app, `/api/chat/conversations/${conversationId}/messages`)).status, 404);
    assert.equal((await get(app, `/api/chat/messages/${messageId}`)).status, 404);
    assert.equal((await get(app, "/api/chat/conversations?applicationId=app-1")).json.pagination.total, 0);
    assert.equal((await ask(app, "still there?", { conversationId })).status, 404);

    // Firestore is the permanent source of truth — nothing was actually removed.
    assert.equal(firestore.count("conversations"), 1);
    assert.equal(firestore.count("messages"), 2);
    assert.equal(firestore.documents("conversations")[0]!.status, "DELETED");
  } finally {
    await customerApi.stop();
  }
});

test("an OpenAI outage still answers with the frozen fallback, and that answer is persisted", async () => {
  const { app, customerApi } = await buildChatApp({
    languageModel: {
      analyzeIntent: async () => {
        throw new Error("openai is down");
      },
      generateResponse: async () => {
        throw new Error("openai is down");
      }
    }
  });

  try {
    const response = await ask(app, "why is this failing?");

    // Milestone 11 behaviour, unchanged: a node failure degrades to the frozen
    // fallback answer rather than failing the request, so the turn succeeded.
    assert.equal(response.status, 200);
    assert.equal(response.json.data.message, FALLBACK_RESPONSE_MESSAGE);
    assert.equal(response.body.includes("openai is down"), false, "internal failure detail must not reach the client");

    const messages = await get(app, `/api/chat/conversations/${response.json.data.conversationId}/messages`);
    assert.deepEqual(
      messages.json.data.map((message: any) => [message.senderType, message.status]),
      [
        ["USER", "COMPLETED"],
        ["AI", "COMPLETED"]
      ]
    );
    assert.equal(messages.json.data[1].content, FALLBACK_RESPONSE_MESSAGE);
  } finally {
    await customerApi.stop();
  }
});

test("a workflow that fails outright persists the user message and a FAILED AI message, and returns 500", async () => {
  const { app, customerApi, firestore } = await buildChatApp({ failingWorkflow: true });

  try {
    const response = await ask(app, "why is this failing?");

    assert.equal(response.status, 500);
    assert.equal(response.json.error.code, "INTERNAL_SERVER_ERROR");

    // The turn is still recorded: the conversation exists with both messages.
    assert.equal(firestore.count("conversations"), 1);
    const conversationId = firestore.documents("conversations")[0]!.conversationId as string;

    const messages = await get(app, `/api/chat/conversations/${conversationId}/messages`);
    assert.equal(messages.json.pagination.total, 2);
    assert.deepEqual(
      messages.json.data.map((message: any) => [message.senderType, message.status]),
      [
        ["USER", "COMPLETED"],
        ["AI", "FAILED"]
      ]
    );
    // The stored message carries a fixed, safe string — the underlying error
    // text (which Milestone 11's RunAiWorkflowUseCase does put in the transient
    // 500 body) is never written to Firestore, where it would be read back
    // through the message APIs forever.
    assert.equal(messages.json.data[1].content, AI_MESSAGE_FAILURE_CONTENT);
    const stored = JSON.stringify(firestore.documents("messages"));
    assert.equal(stored.includes("ECONNREFUSED"), false);
    assert.equal(stored.includes("10.0.0.5"), false);

    // The failed turn is still visible as activity on the conversation.
    const conversation = await get(app, `/api/chat/conversations/${conversationId}`);
    assert.equal(conversation.json.data.lastMessageAt, messages.json.data[1].createdAt);
  } finally {
    await customerApi.stop();
  }
});

test("GET /messages/:messageId returns a single message the caller owns", async () => {
  const { app, customerApi } = await buildChatApp({
    languageModel: { generateResponse: async () => "Two products are low in stock." }
  });

  try {
    const created = await ask(app, "Which products are low in stock?");

    const message = await get(app, `/api/chat/messages/${created.json.data.messageId}`);

    assert.equal(message.status, 200);
    assert.equal(message.json.data.senderType, "AI");
    assert.equal(message.json.data.contentType, "MARKDOWN");
    assert.equal(message.json.data.content, "Two products are low in stock.");
    assert.equal(message.json.data.conversationId, created.json.data.conversationId);
  } finally {
    await customerApi.stop();
  }
});

test("a tool-backed turn records the tool it used, but never the customer API response", async () => {
  const { app, customerApi, firestore } = await buildChatApp({
    languageModel: {
      analyzeIntent: async () => "SINGLE_TOOL",
      generateResponse: async () => "Two products are low in stock."
    }
  });

  try {
    const created = await ask(app, "Which products are low in stock?");

    assert.equal(customerApi.received.length, 1, "the real tool call happened");

    const message = await get(app, `/api/chat/messages/${created.json.data.messageId}`);
    assert.deepEqual(message.json.data.toolsUsed, ["tool-low-stock"]);

    const stored = JSON.stringify(firestore.documents("messages"));
    assert.equal(stored.includes("BOLT-1"), false, "complete API responses must never be stored");
    assert.equal(stored.includes("super-secret-integration-token"), false);
  } finally {
    await customerApi.stop();
  }
});

test("the conversation listing is scoped to one application", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const inventory = await ask(app, "inventory question", { applicationId: "app-1" });
    const crm = await ask(app, "crm question", { applicationId: "app-2" });

    const first = await get(app, "/api/chat/conversations?applicationId=app-1");
    const second = await get(app, "/api/chat/conversations?applicationId=app-2");

    assert.equal(first.json.pagination.total, 1);
    assert.deepEqual(
      first.json.data.map((conversation: any) => conversation.conversationId),
      [inventory.json.data.conversationId]
    );
    assert.equal(second.json.pagination.total, 1);
    assert.deepEqual(
      second.json.data.map((conversation: any) => conversation.conversationId),
      [crm.json.data.conversationId]
    );
  } finally {
    await customerApi.stop();
  }
});

test("the application-scoped listing keeps lastMessageAt DESC ordering and pagination", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    const first = await ask(app, "first");
    const second = await ask(app, "second");
    const third = await ask(app, "third");
    await ask(app, "other application", { applicationId: "app-2" });

    const page1 = await get(app, "/api/chat/conversations?applicationId=app-1&page=1&limit=2");
    const page2 = await get(app, "/api/chat/conversations?applicationId=app-1&page=2&limit=2");

    assert.deepEqual(page1.json.pagination, { page: 1, limit: 2, total: 3, totalPages: 2 });
    assert.deepEqual(
      [...page1.json.data, ...page2.json.data].map((conversation: any) => conversation.conversationId),
      [third.json.data.conversationId, second.json.data.conversationId, first.json.data.conversationId]
    );
  } finally {
    await customerApi.stop();
  }
});

test("a conversation of another application never appears in the listing, even for its owner", async () => {
  const { app, customerApi } = await buildChatApp();

  try {
    await ask(app, "crm question", { applicationId: "app-2" });

    const inventoryList = await get(app, "/api/chat/conversations?applicationId=app-1");

    assert.equal(inventoryList.status, 200);
    assert.equal(inventoryList.json.pagination.total, 0);
    assert.deepEqual(inventoryList.json.data, []);
  } finally {
    await customerApi.stop();
  }
});
