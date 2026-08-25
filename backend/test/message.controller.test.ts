import assert from "node:assert/strict";
import test from "node:test";

import express from "express";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import { conversationIdParamsSchema } from "../src/modules/chat/conversation/dto/conversation-id.params.js";
import { getMessageController, listConversationMessagesController } from "../src/modules/chat/message/controller/message.controller.js";
import { listMessagesQuerySchema } from "../src/modules/chat/message/dto/list-messages.query.js";
import { messageIdParamsSchema } from "../src/modules/chat/message/dto/message-id.params.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { aMessage } from "./helpers/chat-store.js";
import { createToken, testJwtSecret } from "./helpers/fixtures.js";
import { request } from "./helpers/http.js";

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const recordingChecker = (): PermissionChecker & { asked: string[] } => {
  const asked: string[] = [];

  return { asked, execute: async ({ permission }) => (asked.push(permission), true) };
};

const message = aMessage({
  messageId: "msg-1",
  senderType: "AI",
  contentType: "MARKDOWN",
  content: "Two products are low in stock.",
  toolsUsed: ["tool-low-stock"],
  metadata: { intent: "SINGLE_TOOL", retryCount: 0 }
});

type Stubs = {
  list?: Parameters<typeof listConversationMessagesController>[0];
  get?: Parameters<typeof getMessageController>[0];
};

const buildApp = (stubs: Stubs = {}, checkPermission: PermissionChecker = alwaysAllow): express.Express => {
  const app = express();
  app.use(express.json());
  app.use(authenticateJwt({ verificationKey: testJwtSecret }));

  app.get(
    "/api/chat/conversations/:conversationId/messages",
    requirePermission("chat:conversation:view", { checkPermission }),
    validateRequest({ params: conversationIdParamsSchema, query: listMessagesQuerySchema }),
    listConversationMessagesController(
      stubs.list ?? { execute: async () => ({ items: [message], total: 1, page: 1, limit: 20, totalPages: 1 }) }
    )
  );

  app.get(
    "/api/chat/messages/:messageId",
    requirePermission("chat:conversation:view", { checkPermission }),
    validateRequest({ params: messageIdParamsSchema }),
    getMessageController(stubs.get ?? { execute: async () => message })
  );

  app.use(errorMiddleware);

  return app;
};

const token = async () => createToken({ userId: "user-1", companyId: "company-1", role: "User" });

test("GET /conversations/:id/messages returns the frozen list envelope with pagination metadata", async () => {
  const app = buildApp();

  const response = await request(app, "/api/chat/conversations/conv-1/messages?page=1&limit=20", { token: await token() });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Messages fetched successfully");
  assert.deepEqual(response.json.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
  assert.equal(response.json.data.length, 1);
});

test("the message response exposes the client fields only — never metadata or ownership keys", async () => {
  const app = buildApp();

  const response = await request(app, "/api/chat/messages/msg-1", { token: await token() });

  assert.deepEqual(Object.keys(response.json.data).sort(), [
    "applicationId",
    "content",
    "contentType",
    "conversationId",
    "createdAt",
    "messageId",
    "senderType",
    "status",
    "toolsUsed"
  ]);
  assert.equal(response.body.includes("metadata"), false, "debug metadata must not become a de-facto API");
  assert.equal(response.body.includes("companyId"), false);
  assert.equal(response.body.includes("userId"), false);
});

test("the listing is scoped to the JWT's company and user, and the conversation from the route", async () => {
  let captured: unknown;
  const app = buildApp({
    list: {
      execute: async (input) => {
        captured = input;
        return { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };
      }
    }
  });

  await request(app, "/api/chat/conversations/conv-7/messages", { token: await token() });

  assert.deepEqual(captured, { companyId: "company-1", userId: "user-1", conversationId: "conv-7", page: 1, limit: 20 });
});

test("both message routes require chat:conversation:view", async () => {
  const checker = recordingChecker();
  const app = buildApp({}, checker);
  const bearer = await token();

  await request(app, "/api/chat/conversations/conv-1/messages", { token: bearer });
  await request(app, "/api/chat/messages/msg-1", { token: bearer });

  assert.deepEqual(checker.asked, ["chat:conversation:view", "chat:conversation:view"]);
});

test("a denied permission returns 403 before the use case runs", async () => {
  let called = false;
  const app = buildApp(
    {
      get: {
        execute: async () => {
          called = true;
          return message;
        }
      }
    },
    alwaysDeny
  );

  const response = await request(app, "/api/chat/messages/msg-1", { token: await token() });

  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test("both message routes require authentication", async () => {
  const app = buildApp();

  for (const path of ["/api/chat/conversations/conv-1/messages", "/api/chat/messages/msg-1"]) {
    assert.equal((await request(app, path)).status, 401, `${path} should require authentication`);
  }
});

test("invalid pagination on the message listing is a 400", async () => {
  const app = buildApp();
  const bearer = await token();

  for (const query of ["?page=0", "?limit=101", "?order=desc"]) {
    const response = await request(app, `/api/chat/conversations/conv-1/messages${query}`, { token: bearer });

    assert.equal(response.status, 400, `${query} should be rejected`);
    assert.equal(response.json.error.code, "VALIDATION_ERROR");
  }
});

test("a 404 from the use case reaches the client in the frozen error envelope", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");
  const app = buildApp({
    get: {
      execute: async () => {
        throw new AppError("Message not found.", 404);
      }
    }
  });

  const response = await request(app, "/api/chat/messages/msg-1", { token: await token() });

  assert.equal(response.status, 404);
  assert.deepEqual(response.json, { success: false, message: "Message not found.", error: { code: "NOT_FOUND" } });
});
