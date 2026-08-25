import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import { sendChatMessageController } from "../src/modules/chat/controller/chat.controller.js";
import { applicationIdParamsSchema } from "../src/modules/chat/dto/application-id.params.js";
import { sendMessageRequestSchema } from "../src/modules/chat/dto/send-message.request.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";

const secret = new TextEncoder().encode("test-main-application-secret");

const createToken = async (claims: Record<string, unknown>): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime("1h").sign(secret);

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const sendRequest = async (
  app: express.Express,
  path: string,
  options: { token?: string; body?: unknown } = {}
): Promise<{ status: number; data: any }> => {
  app.use(errorMiddleware);

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: "POST",
      headers: {
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body !== undefined ? { "content-type": "application/json" } : {})
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    return { status: response.status, data: await response.json() };
  } finally {
    server.close();
    await once(server, "close");
  }
};

const mountRoute = (
  app: express.Express,
  options: { checkPermission?: PermissionChecker; sendChatMessage?: Parameters<typeof sendChatMessageController>[0] } = {}
): void => {
  app.post(
    "/chat/applications/:applicationId/messages",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("chat:conversation:create", { checkPermission: options.checkPermission ?? alwaysAllow }),
    validateRequest({ params: applicationIdParamsSchema, body: sendMessageRequestSchema }),
    sendChatMessageController(options.sendChatMessage)
  );
};

test("POST .../messages - scopes companyId/userId from the JWT and applicationId from the route, returns the AI response", async () => {
  const app = express();
  app.use(express.json());

  let capturedInput: unknown;
  mountRoute(app, {
    sendChatMessage: {
      execute: async (input) => {
        capturedInput = input;
        return { conversationId: "conv-1", messageId: "msg-2", message: "You have 3 orders pending." };
      }
    }
  });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/chat/applications/app-1/messages", {
    token,
    body: { message: "What is my order status?" }
  });

  assert.equal(response.status, 200);
  assert.equal(response.data.success, true);
  assert.deepEqual(response.data.data, {
    conversationId: "conv-1",
    messageId: "msg-2",
    message: "You have 3 orders pending."
  });
  // No conversationId in the body means "start a new conversation" — the key is
  // omitted entirely rather than passed as undefined.
  assert.deepEqual(capturedInput, {
    message: "What is my order status?",
    companyId: "company-1",
    applicationId: "app-1",
    userId: "user-1"
  });
});

test("POST .../messages - forwards a body conversationId so the existing conversation is continued", async () => {
  const app = express();
  app.use(express.json());

  let capturedInput: any;
  mountRoute(app, {
    sendChatMessage: {
      execute: async (input) => {
        capturedInput = input;
        return { conversationId: "conv-1", messageId: "msg-4", message: "Still 3." };
      }
    }
  });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/chat/applications/app-1/messages", {
    token,
    body: { message: "And now?", conversationId: "conv-1" }
  });

  assert.equal(response.status, 200);
  assert.equal(capturedInput.conversationId, "conv-1");
  assert.equal(response.data.data.conversationId, "conv-1");
});

test("POST .../messages - rejects a userId supplied in the body (ownership never comes from the client)", async () => {
  const app = express();
  app.use(express.json());

  mountRoute(app, {
    sendChatMessage: { execute: async () => ({ conversationId: "c", messageId: "m", message: "unused" }) }
  });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/chat/applications/app-1/messages", {
    token,
    body: { message: "hi", userId: "someone-else" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
});

test("POST .../messages - rejects a companyId supplied in the body (unknown field)", async () => {
  const app = express();
  app.use(express.json());

  mountRoute(app, { sendChatMessage: { execute: async () => ({ conversationId: "c", messageId: "m", message: "unused" }) } });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/chat/applications/app-1/messages", {
    token,
    body: { message: "hi", companyId: "attacker-supplied-company" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
});

test("POST .../messages - missing/invalid JWT returns 401 before authorization or validation run", async () => {
  const app = express();
  app.use(express.json());

  let authorizationCalled = false;
  mountRoute(app, {
    checkPermission: {
      execute: async () => {
        authorizationCalled = true;
        return true;
      }
    },
    sendChatMessage: { execute: async () => ({ conversationId: "c", messageId: "m", message: "unused" }) }
  });

  const response = await sendRequest(app, "/chat/applications/app-1/messages", { body: { message: "hi" } });

  assert.equal(response.status, 401);
  assert.equal(authorizationCalled, false);
});

test("POST .../messages - insufficient permission returns 403 before validation runs", async () => {
  const app = express();
  app.use(express.json());

  mountRoute(app, { checkPermission: alwaysDeny, sendChatMessage: { execute: async () => ({ conversationId: "c", messageId: "m", message: "unused" }) } });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/chat/applications/app-1/messages", { token, body: { garbage: true } });

  assert.equal(response.status, 403);
});

test("POST .../messages - empty message body returns 400 VALIDATION_ERROR", async () => {
  const app = express();
  app.use(express.json());

  mountRoute(app, { sendChatMessage: { execute: async () => ({ conversationId: "c", messageId: "m", message: "unused" }) } });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/chat/applications/app-1/messages", { token, body: { message: "" } });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
});

test("POST .../messages - propagates a 404 NOT_FOUND from the use case when applicationId is invalid/cross-tenant", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");

  const app = express();
  app.use(express.json());

  mountRoute(app, {
    sendChatMessage: {
      execute: async () => {
        throw new AppError("Integration not found.", 404);
      }
    }
  });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/chat/applications/missing-app/messages", { token, body: { message: "hi" } });

  assert.equal(response.status, 404);
  assert.equal(response.data.error.code, "NOT_FOUND");
});
