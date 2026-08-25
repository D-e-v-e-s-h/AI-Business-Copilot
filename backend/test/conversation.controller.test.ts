import assert from "node:assert/strict";
import test from "node:test";

import express from "express";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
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
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { aConversation } from "./helpers/chat-store.js";
import { createToken, testJwtSecret } from "./helpers/fixtures.js";
import { request } from "./helpers/http.js";

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

/** Records which permission each route asked for, so the frozen matrix mapping is asserted. */
const recordingChecker = (): PermissionChecker & { asked: string[] } => {
  const asked: string[] = [];

  return { asked, execute: async ({ permission }) => (asked.push(permission), true) };
};

type Stubs = {
  list?: Parameters<typeof listConversationsController>[0];
  get?: Parameters<typeof getConversationController>[0];
  update?: Parameters<typeof updateConversationController>[0];
  archive?: Parameters<typeof archiveConversationController>[0];
  remove?: Parameters<typeof deleteConversationController>[0];
};

const conversation = aConversation({ conversationId: "conv-1", title: "Stock questions" });

const buildApp = (stubs: Stubs = {}, checkPermission: PermissionChecker = alwaysAllow): express.Express => {
  const app = express();
  app.use(express.json());
  app.use(authenticateJwt({ verificationKey: testJwtSecret }));

  app.get(
    "/api/chat/conversations",
    requirePermission("chat:conversation:view", { checkPermission }),
    validateRequest({ query: listConversationsQuerySchema }),
    listConversationsController(
      stubs.list ?? { execute: async () => ({ items: [conversation], total: 1, page: 1, limit: 20, totalPages: 1 }) }
    )
  );

  app.get(
    "/api/chat/conversations/:conversationId",
    requirePermission("chat:conversation:view", { checkPermission }),
    validateRequest({ params: conversationIdParamsSchema }),
    getConversationController(stubs.get ?? { execute: async () => conversation })
  );

  app.patch(
    "/api/chat/conversations/:conversationId/archive",
    requirePermission("chat:conversation:update", { checkPermission }),
    validateRequest({ params: conversationIdParamsSchema }),
    archiveConversationController(stubs.archive ?? { execute: async () => ({ ...conversation, status: "ARCHIVED" }) })
  );

  app.patch(
    "/api/chat/conversations/:conversationId",
    requirePermission("chat:conversation:update", { checkPermission }),
    validateRequest({ params: conversationIdParamsSchema, body: updateConversationRequestSchema }),
    updateConversationController(stubs.update ?? { execute: async ({ title }) => ({ ...conversation, title }) })
  );

  app.delete(
    "/api/chat/conversations/:conversationId",
    requirePermission("chat:conversation:delete", { checkPermission }),
    validateRequest({ params: conversationIdParamsSchema }),
    deleteConversationController(stubs.remove ?? { execute: async () => ({ ...conversation, status: "DELETED" }) })
  );

  app.use(errorMiddleware);

  return app;
};

const token = async (claims: Record<string, unknown> = { userId: "user-1", companyId: "company-1", role: "Intern" }) =>
  createToken(claims);

test("GET /conversations returns the frozen list envelope with pagination metadata", async () => {
  const app = buildApp();

  const response = await request(app, "/api/chat/conversations?applicationId=app-1&page=1&limit=20", { token: await token() });

  assert.equal(response.status, 200);
  assert.equal(response.json.success, true);
  assert.equal(response.json.message, "Conversations fetched successfully");
  assert.deepEqual(response.json.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
  assert.equal(response.json.data.length, 1);
});

test("the conversation response never exposes the ownership keys stored in Firestore", async () => {
  const app = buildApp();

  const response = await request(app, "/api/chat/conversations/conv-1", { token: await token() });

  assert.deepEqual(Object.keys(response.json.data).sort(), [
    "applicationId",
    "conversationId",
    "createdAt",
    "lastMessageAt",
    "status",
    "title",
    "updatedAt"
  ]);
  assert.equal(response.body.includes("companyId"), false);
  assert.equal(response.body.includes("userId"), false);
});

test("GET /conversations scopes the listing to the JWT's company and user", async () => {
  let captured: unknown;
  const app = buildApp({
    list: {
      execute: async (input) => {
        captured = input;
        return { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };
      }
    }
  });

  await request(app, "/api/chat/conversations?applicationId=app-7", {
    token: await token({ userId: "user-9", companyId: "company-9", role: "Admin" })
  });

  assert.deepEqual(captured, {
    companyId: "company-9",
    userId: "user-9",
    applicationId: "app-7",
    page: 1,
    limit: 20
  });
});

test("GET /conversations applies the default page and limit when none are supplied", async () => {
  let captured: any;
  const app = buildApp({
    list: {
      execute: async (input) => {
        captured = input;
        return { items: [], total: 0, page: input.page, limit: input.limit, totalPages: 0 };
      }
    }
  });

  await request(app, "/api/chat/conversations?applicationId=app-1", { token: await token() });

  assert.equal(captured.page, 1);
  assert.equal(captured.limit, 20);
  assert.equal(captured.applicationId, "app-1");
});

test("GET /conversations rejects invalid or unknown query parameters", async () => {
  const app = buildApp();
  const bearer = await token();

  const queries = [
    "?applicationId=app-1&page=0",
    "?applicationId=app-1&limit=0",
    "?applicationId=app-1&limit=101",
    "?applicationId=app-1&page=abc",
    "?applicationId=app-1&sortBy=title",
    "?applicationId="
  ];

  for (const query of queries) {
    const response = await request(app, `/api/chat/conversations${query}`, { token: bearer });

    assert.equal(response.status, 400, `${query} should be rejected`);
    assert.equal(response.json.error.code, "VALIDATION_ERROR");
  }
});

test("GET /conversations requires applicationId", async () => {
  let called = false;
  const app = buildApp({
    list: {
      execute: async () => {
        called = true;
        return { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };
      }
    }
  });

  const response = await request(app, "/api/chat/conversations", { token: await token() });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
  assert.equal(response.json.error.fields["query.applicationId"], "Required");
  assert.equal(called, false, "the use case must not run without an applicationId");
});

test("each conversation route requires its permission from the frozen matrix", async () => {
  const checker = recordingChecker();
  const app = buildApp({}, checker);
  const bearer = await token();

  await request(app, "/api/chat/conversations?applicationId=app-1", { token: bearer });
  await request(app, "/api/chat/conversations/conv-1", { token: bearer });
  await request(app, "/api/chat/conversations/conv-1", { method: "PATCH", token: bearer, body: { title: "New" } });
  await request(app, "/api/chat/conversations/conv-1/archive", { method: "PATCH", token: bearer });
  await request(app, "/api/chat/conversations/conv-1", { method: "DELETE", token: bearer });

  assert.deepEqual(checker.asked, [
    "chat:conversation:view",
    "chat:conversation:view",
    "chat:conversation:update",
    "chat:conversation:update",
    "chat:conversation:delete"
  ]);
});

test("a denied permission returns 403 before the use case runs", async () => {
  let called = false;
  const app = buildApp(
    {
      remove: {
        execute: async () => {
          called = true;
          return conversation;
        }
      }
    },
    alwaysDeny
  );

  const response = await request(app, "/api/chat/conversations/conv-1", { method: "DELETE", token: await token() });

  assert.equal(response.status, 403);
  assert.equal(response.json.error.code, "FORBIDDEN");
  assert.equal(called, false);
});

test("every conversation route requires authentication", async () => {
  const app = buildApp();

  for (const [method, path] of [
    ["GET", "/api/chat/conversations"],
    ["GET", "/api/chat/conversations/conv-1"],
    ["PATCH", "/api/chat/conversations/conv-1"],
    ["PATCH", "/api/chat/conversations/conv-1/archive"],
    ["DELETE", "/api/chat/conversations/conv-1"]
  ] as const) {
    const response = await request(app, path, { method });

    assert.equal(response.status, 401, `${method} ${path} should require authentication`);
  }
});

test("PATCH /conversations/:id updates the title and rejects anything else in the body", async () => {
  const app = buildApp();
  const bearer = await token();

  const ok = await request(app, "/api/chat/conversations/conv-1", {
    method: "PATCH",
    token: bearer,
    body: { title: "Quarterly stock review" }
  });

  assert.equal(ok.status, 200);
  assert.equal(ok.json.data.title, "Quarterly stock review");

  for (const body of [{}, { title: "" }, { title: "a".repeat(201) }, { title: "ok", status: "ACTIVE" }, { status: "DELETED" }]) {
    const response = await request(app, "/api/chat/conversations/conv-1", { method: "PATCH", token: bearer, body });

    assert.equal(response.status, 400, `${JSON.stringify(body)} should be rejected`);
    assert.equal(response.json.error.code, "VALIDATION_ERROR");
  }
});

test("PATCH /conversations/:id/archive returns the archived conversation", async () => {
  const app = buildApp();

  const response = await request(app, "/api/chat/conversations/conv-1/archive", { method: "PATCH", token: await token() });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Conversation archived successfully");
  assert.equal(response.json.data.status, "ARCHIVED");
});

test("DELETE /conversations/:id returns the soft-deleted conversation", async () => {
  const app = buildApp();

  const response = await request(app, "/api/chat/conversations/conv-1", { method: "DELETE", token: await token() });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Conversation deleted successfully");
  assert.equal(response.json.data.status, "DELETED");
});

test("a 404 from a use case reaches the client in the frozen error envelope", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");
  const app = buildApp({
    get: {
      execute: async () => {
        throw new AppError("Conversation not found.", 404);
      }
    }
  });

  const response = await request(app, "/api/chat/conversations/conv-1", { token: await token() });

  assert.equal(response.status, 404);
  assert.deepEqual(response.json, {
    success: false,
    message: "Conversation not found.",
    error: { code: "NOT_FOUND" }
  });
});
