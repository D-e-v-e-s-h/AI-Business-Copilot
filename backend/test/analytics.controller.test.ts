import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import type { Analytics } from "../src/modules/analytics/domain/entities/analytics.entity.js";
import {
  getAnalyticsController,
  listAnalyticsController,
  listAnalyticsForApplicationController
} from "../src/modules/analytics/controller/analytics.controller.js";
import { analyticsIdParamsSchema } from "../src/modules/analytics/dto/analytics-id.params.js";
import { applicationIdParamsSchema } from "../src/modules/analytics/dto/application-id.params.js";
import { listAnalyticsForApplicationQuerySchema } from "../src/modules/analytics/dto/list-analytics-for-application.query.js";
import { listAnalyticsQuerySchema } from "../src/modules/analytics/dto/list-analytics.query.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";

const secret = new TextEncoder().encode("test-main-application-secret");

const createToken = async (claims: Record<string, unknown>): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime("1h").sign(secret);

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const sample: Analytics = {
  analyticsId: "ana-1",
  companyId: "company-1",
  applicationId: "app-1",
  date: "2026-08-08",
  metrics: [{ key: "sales", label: "Total Sales", value: 52000 }],
  aiSummary: "Sales increased by 12% compared to yesterday.",
  status: "COMPLETED",
  createdAt: "2026-08-08T00:00:00.000Z",
  updatedAt: "2026-08-08T00:00:00.000Z"
};

const sendRequest = async (
  app: express.Express,
  path: string,
  options: { token?: string } = {}
): Promise<{ status: number; data: any }> => {
  app.use(errorMiddleware);

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      headers: options.token ? { Authorization: `Bearer ${options.token}` } : {}
    });

    return { status: response.status, data: await response.json() };
  } finally {
    server.close();
    await once(server, "close");
  }
};

test("GET /analytics - lists analytics records with pagination metadata, scoped to the caller's company", async () => {
  const app = express();

  let capturedCompanyId: string | undefined;
  app.get(
    "/analytics",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", { checkPermission: alwaysAllow }),
    validateRequest({ query: listAnalyticsQuerySchema }),
    listAnalyticsController({
      execute: async (input) => {
        capturedCompanyId = input.companyId;
        return { items: [sample], total: 1, page: 1, limit: 20, totalPages: 1 };
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Manager" });
  const response = await sendRequest(app, "/analytics", { token });

  assert.equal(response.status, 200);
  assert.equal(capturedCompanyId, "company-1");
  assert.equal(response.data.data.length, 1);
  assert.deepEqual(response.data.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
});

test("GET /analytics - missing/invalid JWT returns 401 before authorization or validation run", async () => {
  const app = express();

  let authorizationCalled = false;
  app.get(
    "/analytics",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", {
      checkPermission: { execute: async () => { authorizationCalled = true; return true; } }
    }),
    validateRequest({ query: listAnalyticsQuerySchema }),
    listAnalyticsController({ execute: async () => ({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 }) })
  );

  const response = await sendRequest(app, "/analytics");

  assert.equal(response.status, 401);
  assert.equal(authorizationCalled, false);
});

test("GET /analytics - Employee role is forbidden (frozen matrix grants analytics:view only to Super Admin/Admin/Manager)", async () => {
  const app = express();

  app.get(
    "/analytics",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", { checkPermission: alwaysDeny }),
    validateRequest({ query: listAnalyticsQuerySchema }),
    listAnalyticsController({ execute: async () => ({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 }) })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "/analytics", { token });

  assert.equal(response.status, 403);
});

test("GET /analytics - invalid query returns 400 VALIDATION_ERROR", async () => {
  const app = express();

  app.get(
    "/analytics",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", { checkPermission: alwaysAllow }),
    validateRequest({ query: listAnalyticsQuerySchema }),
    listAnalyticsController({ execute: async () => ({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 }) })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "/analytics?limit=0", { token });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
});

test("GET /analytics/:analyticsId - returns 404 NOT_FOUND when the use case throws", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");
  const { ERROR_CODES } = await import("../src/shared/errors/error-codes.js");

  const app = express();

  app.get(
    "/analytics/:analyticsId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: analyticsIdParamsSchema }),
    getAnalyticsController({
      execute: async () => {
        throw new AppError("Analytics record not found.", 404, ERROR_CODES.NOT_FOUND);
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Manager" });
  const response = await sendRequest(app, "/analytics/missing-id", { token });

  assert.equal(response.status, 404);
  assert.equal(response.data.error.code, "NOT_FOUND");
});

test("GET /analytics/:analyticsId - returns the analytics record", async () => {
  const app = express();

  app.get(
    "/analytics/:analyticsId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: analyticsIdParamsSchema }),
    getAnalyticsController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Super Admin" });
  const response = await sendRequest(app, "/analytics/ana-1", { token });

  assert.equal(response.status, 200);
  assert.equal(response.data.data.analyticsId, "ana-1");
  assert.deepEqual(response.data.data.metrics, sample.metrics);
});

test("GET /analytics/application/:applicationId - scopes companyId/applicationId to the JWT and route param", async () => {
  const app = express();

  let captured: { companyId: string; applicationId: string; from?: string; to?: string; limit: number } | undefined;
  app.get(
    "/analytics/application/:applicationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: applicationIdParamsSchema, query: listAnalyticsForApplicationQuerySchema }),
    listAnalyticsForApplicationController({
      execute: async (input) => {
        captured = input;
        return [sample];
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "/analytics/application/app-1?from=2026-08-01&to=2026-08-10&limit=5", { token });

  assert.equal(response.status, 200);
  assert.equal(response.data.data.length, 1);
  assert.deepEqual(captured, {
    companyId: "company-1",
    applicationId: "app-1",
    from: "2026-08-01",
    to: "2026-08-10",
    limit: 5
  });
  assert.equal(response.data.pagination, undefined);
});

test("GET /analytics/application/:applicationId - invalid date format returns 400 VALIDATION_ERROR", async () => {
  const app = express();

  app.get(
    "/analytics/application/:applicationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("analytics:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: applicationIdParamsSchema, query: listAnalyticsForApplicationQuerySchema }),
    listAnalyticsForApplicationController({ execute: async () => [] })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "/analytics/application/app-1?from=not-a-date", { token });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
});
