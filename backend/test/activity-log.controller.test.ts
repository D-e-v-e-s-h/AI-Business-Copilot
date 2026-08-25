import assert from "node:assert/strict";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { ActivityLog } from "../src/modules/activity-logs/domain/entities/activity-log.entity.js";
import {
  getActivityLogController,
  listActivityLogsController
} from "../src/modules/activity-logs/controller/activity-log.controller.js";
import { activityLogIdParamsSchema } from "../src/modules/activity-logs/dto/activity-log-id.params.js";
import { listActivityLogsQuerySchema } from "../src/modules/activity-logs/dto/list-activity-logs.query.js";
import type { ListActivityLogsInput } from "../src/modules/activity-logs/usecase/list-activity-logs.usecase.js";
import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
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

const sample: ActivityLog = {
  activityLogId: "log-1",
  companyId: "company-1",
  userId: "usr_001",
  action: "UPDATE",
  resource: "INTEGRATION",
  resourceId: "int-1",
  status: "SUCCESS",
  metadata: { applicationName: "Inventory ERP", updatedFields: ["baseApiUrl"] },
  createdAt: "2026-08-08T11:45:00.000Z"
};

const listApp = (
  execute: (input: ListActivityLogsInput) => Promise<{
    items: ActivityLog[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>,
  checkPermission: PermissionChecker = alwaysAllow
): express.Express => {
  const app = express();

  app.get(
    "/activity-logs",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("activity-log:view", { checkPermission }),
    validateRequest({ query: listActivityLogsQuerySchema }),
    listActivityLogsController({ execute })
  );
  app.use(errorMiddleware);

  return app;
};

const adminToken = (): Promise<string> => createToken({ userId: "usr_001", companyId: "company-1", role: "Admin" });

const emptyResult = { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };

test("GET /activity-logs - returns the standard list envelope with pagination", async () => {
  const app = listApp(async () => ({ items: [sample], total: 1, page: 1, limit: 20, totalPages: 1 }));

  const response = await request(app, "/activity-logs", { token: await adminToken() });

  assert.equal(response.status, 200);
  assert.equal(response.json.success, true);
  assert.equal(response.json.message, "Activity logs fetched successfully");
  assert.deepEqual(response.json.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
  assert.deepEqual(response.json.data, [
    {
      activityLogId: "log-1",
      companyId: "company-1",
      userId: "usr_001",
      action: "UPDATE",
      resource: "INTEGRATION",
      resourceId: "int-1",
      status: "SUCCESS",
      metadata: { applicationName: "Inventory ERP", updatedFields: ["baseApiUrl"] },
      createdAt: "2026-08-08T11:45:00.000Z"
    }
  ]);
});

test("GET /activity-logs - companyId always comes from the token", async () => {
  let captured: ListActivityLogsInput | undefined;
  const app = listApp(async (input) => {
    captured = input;

    return emptyResult;
  });

  await request(app, "/activity-logs", { token: await adminToken() });

  assert.equal(captured?.companyId, "company-1");
});

test("GET /activity-logs - a companyId query parameter is rejected, not honoured", async () => {
  // `.strict()` means a client cannot even attempt to widen or redirect scope
  // (decision D6); the attempt is a 400 rather than a silently ignored field.
  let called = false;
  const app = listApp(async () => {
    called = true;

    return emptyResult;
  });

  const response = await request(app, "/activity-logs?companyId=company-2", { token: await adminToken() });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
  assert.equal(called, false);
});

test("GET /activity-logs - passes every frozen filter through, combined", async () => {
  let captured: ListActivityLogsInput | undefined;
  const app = listApp(async (input) => {
    captured = input;

    return emptyResult;
  });

  await request(
    app,
    "/activity-logs?userId=usr_002&action=UPDATE&resource=REPORT_SETTINGS&from=2026-08-01&to=2026-08-10&page=2&limit=50",
    { token: await adminToken() }
  );

  assert.equal(captured?.userId, "usr_002");
  assert.equal(captured?.action, "UPDATE");
  assert.equal(captured?.resource, "REPORT_SETTINGS");
  assert.equal(captured?.from, "2026-08-01");
  assert.equal(captured?.to, "2026-08-10");
  assert.equal(captured?.page, 2);
  assert.equal(captured?.limit, 50);
});

test("GET /activity-logs - page and limit default to 1 and 20", async () => {
  let captured: ListActivityLogsInput | undefined;
  const app = listApp(async (input) => {
    captured = input;

    return emptyResult;
  });

  await request(app, "/activity-logs", { token: await adminToken() });

  assert.equal(captured?.page, 1);
  assert.equal(captured?.limit, 20);
});

test("GET /activity-logs - rejects an action or resource outside the controlled vocabulary", async () => {
  const app = listApp(async () => emptyResult);
  const token = await adminToken();

  const badAction = await request(app, "/activity-logs?action=DELETE", { token });
  const badResource = await request(app, "/activity-logs?resource=CONVERSATION", { token });

  assert.equal(badAction.status, 400);
  assert.equal(badAction.json.error.code, "VALIDATION_ERROR");
  assert.ok(badAction.json.error.fields["query.action"]);
  assert.equal(badResource.status, 400);
  assert.ok(badResource.json.error.fields["query.resource"]);
});

test("GET /activity-logs - rejects malformed dates and out-of-range pagination", async () => {
  const app = listApp(async () => emptyResult);
  const token = await adminToken();

  const badDate = await request(app, "/activity-logs?from=08-01-2026", { token });
  const badPage = await request(app, "/activity-logs?page=0", { token });
  const badLimit = await request(app, "/activity-logs?limit=500", { token });

  assert.equal(badDate.status, 400);
  assert.ok(badDate.json.error.fields["query.from"]);
  assert.equal(badPage.status, 400);
  assert.equal(badLimit.status, 400);
});

test("GET /activity-logs - unknown query parameters are rejected", async () => {
  const app = listApp(async () => emptyResult);

  const response = await request(app, "/activity-logs?sortBy=createdAt", { token: await adminToken() });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
});

test("GET /activity-logs - missing JWT returns 401 before authorization or validation run", async () => {
  let authorizationCalled = false;
  const app = listApp(
    async () => emptyResult,
    { execute: async () => { authorizationCalled = true; return true; } }
  );

  const response = await request(app, "/activity-logs?action=NOT_VALID");

  assert.equal(response.status, 401);
  assert.equal(response.json.error.code, "UNAUTHORIZED");
  assert.equal(authorizationCalled, false);
});

test("GET /activity-logs - a role without activity-log:view gets 403 before the use case runs", async () => {
  // The frozen matrix grants activity-log:view to Super Admin and Admin only.
  let useCaseCalled = false;
  const app = listApp(async () => {
    useCaseCalled = true;

    return emptyResult;
  }, alwaysDeny);

  const token = await createToken({ userId: "usr_001", companyId: "company-1", role: "Manager" });
  const response = await request(app, "/activity-logs", { token });

  assert.equal(response.status, 403);
  assert.equal(response.json.error.code, "FORBIDDEN");
  assert.equal(useCaseCalled, false);
});

test("GET /activity-logs - a reversed date range surfaces as 400 through the error middleware", async () => {
  const app = listApp(async () => {
    throw new AppError("Validation failed", 400, ERROR_CODES.VALIDATION_ERROR, {
      "query.from": "from must be earlier than or equal to to"
    });
  });

  const response = await request(app, "/activity-logs?from=2026-08-10&to=2026-08-01", { token: await adminToken() });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
});

test("GET /activity-logs/:activityLogId - returns the single-resource envelope", async () => {
  const app = express();
  let captured: [string, string] | undefined;

  app.get(
    "/activity-logs/:activityLogId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("activity-log:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: activityLogIdParamsSchema }),
    getActivityLogController({
      execute: async (companyId, activityLogId) => {
        captured = [companyId, activityLogId];

        return sample;
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/activity-logs/log-1", { token: await adminToken() });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Activity log fetched successfully");
  assert.equal(response.json.data.activityLogId, "log-1");
  assert.deepEqual(captured, ["company-1", "log-1"]);
});

test("GET /activity-logs/:activityLogId - a 404 from the use case keeps the standard envelope", async () => {
  const app = express();

  app.get(
    "/activity-logs/:activityLogId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("activity-log:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: activityLogIdParamsSchema }),
    getActivityLogController({
      execute: async () => {
        throw new AppError("Activity log not found.", 404, ERROR_CODES.NOT_FOUND);
      }
    })
  );
  app.use(errorMiddleware);

  const response = await request(app, "/activity-logs/missing", { token: await adminToken() });

  assert.equal(response.status, 404);
  assert.deepEqual(response.json, {
    success: false,
    message: "Activity log not found.",
    error: { code: "NOT_FOUND" }
  });
});
