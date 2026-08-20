import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express, { type RequestHandler } from "express";

import type { AuthenticatedUser } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";

const validUser: AuthenticatedUser = { userId: "user-123", companyId: "company-456", role: "Manager" };

const attachUser = (user?: AuthenticatedUser): RequestHandler =>
  (request, _response, next) => {
    if (user) {
      request.user = user;
    }

    next();
  };

const fakeChecker = (granted: boolean, calls: Array<{ companyId: string; role: string; permission: string }>): PermissionChecker => ({
  execute: async (input) => {
    calls.push(input);
    return granted;
  }
});

const sendRequest = async (
  user: AuthenticatedUser | undefined,
  checkPermission: PermissionChecker
): Promise<{ status: number; data: unknown }> => {
  const app = express();

  app.get(
    "/analytics",
    attachUser(user),
    requirePermission("analytics:view", { checkPermission }),
    (_request, response) => {
      response.status(200).json({ success: true });
    }
  );
  app.use(errorMiddleware);

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/analytics`);
    return { status: response.status, data: await response.json() };
  } finally {
    server.close();
    await once(server, "close");
  }
};

test("permission allowed continues to the route handler", async () => {
  const calls: Array<{ companyId: string; role: string; permission: string }> = [];
  const response = await sendRequest(validUser, fakeChecker(true, calls));

  assert.equal(response.status, 200);
  assert.deepEqual(response.data, { success: true });
  assert.deepEqual(calls, [{ companyId: "company-456", role: "Manager", permission: "analytics:view" }]);
});

test("permission denied returns 403 Forbidden", async () => {
  const calls: Array<{ companyId: string; role: string; permission: string }> = [];
  const response = await sendRequest(validUser, fakeChecker(false, calls));

  assert.equal(response.status, 403);
  assert.deepEqual(response.data, {
    success: false,
    message: "Forbidden",
    error: { code: "FORBIDDEN" }
  });
});

test("missing req.user (authentication failure) returns 401, not 403", async () => {
  const calls: Array<{ companyId: string; role: string; permission: string }> = [];
  const response = await sendRequest(undefined, fakeChecker(true, calls));

  assert.equal(response.status, 401);
  assert.deepEqual(response.data, {
    success: false,
    message: "Unauthorized",
    error: { code: "UNAUTHORIZED" }
  });
  assert.deepEqual(calls, []);
});
