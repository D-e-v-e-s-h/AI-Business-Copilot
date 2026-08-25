import assert from "node:assert/strict";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import {
  deleteAllNotificationsController,
  deleteNotificationController,
  getNotificationController,
  listNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController
} from "../src/modules/notifications/controller/notification.controller.js";
import { listNotificationsQuerySchema } from "../src/modules/notifications/dto/list-notifications.query.js";
import { noQueryParametersSchema } from "../src/modules/notifications/dto/no-query-parameters.query.js";
import { notificationIdParamsSchema } from "../src/modules/notifications/dto/notification-id.params.js";
import type { Notification } from "../src/modules/notifications/domain/entities/notification.entity.js";
import type { ListNotificationsInput } from "../src/modules/notifications/usecase/list-notifications.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { ERROR_CODES } from "../src/shared/errors/error-codes.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { request } from "./helpers/http.js";

const secret = new TextEncoder().encode("test-main-application-secret");

const createToken = async (claims: Record<string, unknown>): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime("1h").sign(secret);

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const userToken = (): Promise<string> => createToken({ userId: "usr_001", companyId: "company-1", role: "User" });

const sample: Notification = {
  notificationId: "not-1",
  companyId: "company-1",
  userId: "usr_001",
  type: "SUCCESS",
  message: "AI tools are ready.",
  isRead: false,
  redirectPath: null,
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T10:00:00.000Z"
};

const emptyList = { items: [], total: 0, unreadCount: 0, page: 1, limit: 20, totalPages: 0 };

const listApp = (
  execute: (input: ListNotificationsInput) => Promise<{
    items: Notification[];
    total: number;
    unreadCount: number;
    page: number;
    limit: number;
    totalPages: number;
  }>,
  checkPermission: PermissionChecker = alwaysAllow
): express.Express => {
  const app = express();

  app.get(
    "/notifications",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:view", { checkPermission }),
    validateRequest({ query: listNotificationsQuerySchema }),
    listNotificationsController({ execute })
  );
  app.use(errorMiddleware);

  return app;
};

/* ------------------------------------------------------- GET /api/notifications */

test("GET /notifications - returns the list envelope with pagination and unreadCount", async () => {
  const app = listApp(async () => ({ items: [sample], total: 1, unreadCount: 1, page: 1, limit: 20, totalPages: 1 }));

  const response = await request(app, "/notifications", { token: await userToken() });

  assert.equal(response.status, 200);
  assert.equal(response.json.success, true);
  assert.equal(response.json.message, "Notifications fetched successfully");
  assert.deepEqual(response.json.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
  assert.equal(response.json.unreadCount, 1);
  // Ownership keys never leave the backend: they could only echo the caller's
  // own token back at them.
  assert.deepEqual(response.json.data, [
    {
      notificationId: "not-1",
      type: "SUCCESS",
      message: "AI tools are ready.",
      isRead: false,
      redirectPath: null,
      createdAt: "2026-08-25T10:00:00.000Z",
      updatedAt: "2026-08-25T10:00:00.000Z"
    }
  ]);
});

test("GET /notifications - ownership always comes from the token", async () => {
  let captured: ListNotificationsInput | undefined;
  const app = listApp(async (input) => {
    captured = input;

    return emptyList;
  });

  await request(app, "/notifications", { token: await userToken() });

  assert.deepEqual(captured?.owner, { companyId: "company-1", userId: "usr_001" });
});

test("GET /notifications - a userId or companyId query parameter is rejected, not honoured", async () => {
  let called = false;
  const app = listApp(async () => {
    called = true;

    return emptyList;
  });
  const token = await userToken();

  const byUser = await request(app, "/notifications?userId=usr_002", { token });
  const byCompany = await request(app, "/notifications?companyId=company-2", { token });

  assert.equal(byUser.status, 400);
  assert.equal(byUser.json.error.code, "VALIDATION_ERROR");
  assert.equal(byCompany.status, 400);
  assert.equal(called, false, "a scope-widening attempt must never reach the use case");
});

test("GET /notifications - isRead=false is read as false, not coerced to true", async () => {
  // z.coerce.boolean() would turn the string "false" into `true`; the enum
  // transform is what stops the filter quietly doing the opposite.
  let captured: ListNotificationsInput | undefined;
  const app = listApp(async (input) => {
    captured = input;

    return emptyList;
  });
  const token = await userToken();

  await request(app, "/notifications?isRead=false", { token });
  assert.equal(captured?.isRead, false);

  await request(app, "/notifications?isRead=true", { token });
  assert.equal(captured?.isRead, true);
});

test("GET /notifications - isRead is optional and absent means no filter", async () => {
  let captured: ListNotificationsInput | undefined;
  const app = listApp(async (input) => {
    captured = input;

    return emptyList;
  });

  await request(app, "/notifications", { token: await userToken() });

  assert.equal(captured?.isRead, undefined);
  assert.equal(captured?.page, 1);
  assert.equal(captured?.limit, 20);
});

test("GET /notifications - rejects a non-boolean isRead and out-of-range pagination", async () => {
  const app = listApp(async () => emptyList);
  const token = await userToken();

  const badIsRead = await request(app, "/notifications?isRead=yes", { token });
  const badPage = await request(app, "/notifications?page=0", { token });
  const badLimit = await request(app, "/notifications?limit=500", { token });

  assert.equal(badIsRead.status, 400);
  assert.ok(badIsRead.json.error.fields["query.isRead"]);
  assert.equal(badPage.status, 400);
  assert.equal(badLimit.status, 400);
});

test("GET /notifications - unknown query parameters are rejected", async () => {
  const app = listApp(async () => emptyList);

  const response = await request(app, "/notifications?sortBy=createdAt", { token: await userToken() });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
});

test("GET /notifications - missing JWT returns 401 before authorization or validation run", async () => {
  let authorizationCalled = false;
  const app = listApp(async () => emptyList, {
    execute: async () => {
      authorizationCalled = true;

      return true;
    }
  });

  const response = await request(app, "/notifications?isRead=nonsense");

  assert.equal(response.status, 401);
  assert.equal(response.json.error.code, "UNAUTHORIZED");
  assert.equal(authorizationCalled, false);
});

test("GET /notifications - a role without notification:view gets 403 before the use case runs", async () => {
  let useCaseCalled = false;
  const app = listApp(async () => {
    useCaseCalled = true;

    return emptyList;
  }, alwaysDeny);

  const response = await request(app, "/notifications", { token: await userToken() });

  assert.equal(response.status, 403);
  assert.equal(response.json.error.code, "FORBIDDEN");
  assert.equal(useCaseCalled, false);
});

/* ------------------------------------------ GET /api/notifications/:notificationId */

test("GET /notifications/:notificationId - returns the single-resource envelope", async () => {
  const app = express();
  let captured: [{ companyId: string; userId: string }, string] | undefined;

  app.get(
    "/notifications/:notificationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: notificationIdParamsSchema }),
    getNotificationController({
      execute: async (owner, notificationId) => {
        captured = [owner, notificationId];

        return sample;
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/not-1", { token: await userToken() });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Notification fetched successfully");
  assert.equal(response.json.data.notificationId, "not-1");
  assert.deepEqual(captured, [{ companyId: "company-1", userId: "usr_001" }, "not-1"]);
});

test("GET /notifications/:notificationId - a 404 from the use case keeps the standard envelope", async () => {
  const app = express();

  app.get(
    "/notifications/:notificationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: notificationIdParamsSchema }),
    getNotificationController({
      execute: async () => {
        throw new AppError("Notification not found.", 404, ERROR_CODES.NOT_FOUND);
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/missing", { token: await userToken() });

  assert.equal(response.status, 404);
  assert.deepEqual(response.json, {
    success: false,
    message: "Notification not found.",
    error: { code: "NOT_FOUND" }
  });
});

/* --------------------------------- PATCH /api/notifications/:notificationId/read */

test("PATCH /notifications/:notificationId/read - returns the updated notification", async () => {
  const app = express();
  let captured: [{ companyId: string; userId: string }, string] | undefined;

  app.patch(
    "/notifications/:notificationId/read",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:update", { checkPermission: alwaysAllow }),
    validateRequest({ params: notificationIdParamsSchema }),
    markNotificationReadController({
      execute: async (owner, notificationId) => {
        captured = [owner, notificationId];

        return { ...sample, isRead: true };
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/not-1/read", { token: await userToken(), method: "PATCH" });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Notification marked as read");
  assert.equal(response.json.data.isRead, true);
  assert.deepEqual(captured, [{ companyId: "company-1", userId: "usr_001" }, "not-1"]);
});

test("PATCH /notifications/:notificationId/read - a role without notification:update gets 403", async () => {
  const app = express();
  let useCaseCalled = false;

  app.patch(
    "/notifications/:notificationId/read",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:update", { checkPermission: alwaysDeny }),
    validateRequest({ params: notificationIdParamsSchema }),
    markNotificationReadController({
      execute: async () => {
        useCaseCalled = true;

        return sample;
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/not-1/read", { token: await userToken(), method: "PATCH" });

  assert.equal(response.status, 403);
  assert.equal(useCaseCalled, false);
});

/* ----------------------------------------- PATCH /api/notifications/read-all */

test("PATCH /notifications/read-all - returns the updated count", async () => {
  const app = express();
  let captured: { companyId: string; userId: string } | undefined;

  app.patch(
    "/notifications/read-all",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:update", { checkPermission: alwaysAllow }),
    validateRequest({ query: noQueryParametersSchema }),
    markAllNotificationsReadController({
      execute: async (owner) => {
        captured = owner;

        return { updatedCount: 4 };
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/read-all", { token: await userToken(), method: "PATCH" });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "All notifications marked as read");
  assert.deepEqual(response.json.data, { updatedCount: 4 });
  assert.deepEqual(captured, { companyId: "company-1", userId: "usr_001" });
});

test("PATCH /notifications/read-all - a query parameter is rejected rather than silently ignored", async () => {
  const app = express();
  let useCaseCalled = false;

  app.patch(
    "/notifications/read-all",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:update", { checkPermission: alwaysAllow }),
    validateRequest({ query: noQueryParametersSchema }),
    markAllNotificationsReadController({
      execute: async () => {
        useCaseCalled = true;

        return { updatedCount: 0 };
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/read-all?userId=usr_002", {
    token: await userToken(),
    method: "PATCH"
  });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
  assert.equal(useCaseCalled, false);
});

/* ------------------------------- DELETE /api/notifications/:notificationId */

test("DELETE /notifications/:notificationId - returns the deleted notification", async () => {
  const app = express();
  let captured: [{ companyId: string; userId: string }, string] | undefined;

  app.delete(
    "/notifications/:notificationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:delete", { checkPermission: alwaysAllow }),
    validateRequest({ params: notificationIdParamsSchema }),
    deleteNotificationController({
      execute: async (owner, notificationId) => {
        captured = [owner, notificationId];

        return sample;
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/not-1", { token: await userToken(), method: "DELETE" });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Notification deleted successfully");
  assert.equal(response.json.data.notificationId, "not-1");
  assert.deepEqual(captured, [{ companyId: "company-1", userId: "usr_001" }, "not-1"]);
});

test("DELETE /notifications/:notificationId - a role without notification:delete gets 403", async () => {
  const app = express();
  let useCaseCalled = false;

  app.delete(
    "/notifications/:notificationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:delete", { checkPermission: alwaysDeny }),
    validateRequest({ params: notificationIdParamsSchema }),
    deleteNotificationController({
      execute: async () => {
        useCaseCalled = true;

        return sample;
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications/not-1", { token: await userToken(), method: "DELETE" });

  assert.equal(response.status, 403);
  assert.equal(useCaseCalled, false);
});

/* ---------------------------------------------- DELETE /api/notifications */

test("DELETE /notifications - returns the deleted count and scopes to the caller", async () => {
  const app = express();
  let captured: { companyId: string; userId: string } | undefined;

  app.delete(
    "/notifications",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:delete", { checkPermission: alwaysAllow }),
    validateRequest({ query: noQueryParametersSchema }),
    deleteAllNotificationsController({
      execute: async (owner) => {
        captured = owner;

        return { deletedCount: 9 };
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications", { token: await userToken(), method: "DELETE" });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "All notifications deleted successfully");
  assert.deepEqual(response.json.data, { deletedCount: 9 });
  assert.deepEqual(captured, { companyId: "company-1", userId: "usr_001" });
});

test("DELETE /notifications - a userId query parameter cannot redirect a clear-all", async () => {
  const app = express();
  let useCaseCalled = false;

  app.delete(
    "/notifications",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("notification:delete", { checkPermission: alwaysAllow }),
    validateRequest({ query: noQueryParametersSchema }),
    deleteAllNotificationsController({
      execute: async () => {
        useCaseCalled = true;

        return { deletedCount: 0 };
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/notifications?userId=usr_002", { token: await userToken(), method: "DELETE" });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
  assert.equal(useCaseCalled, false);
});
