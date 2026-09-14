import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import {
  activateIntegrationController,
  createIntegrationController,
  deactivateIntegrationController,
  getIntegrationController,
  getIntegrationStatusController,
  listIntegrationsController,
  testConnectionController,
  updateIntegrationController
} from "../src/modules/integrations/controller/integration.controller.js";
import { createIntegrationRequestSchema } from "../src/modules/integrations/dto/create-integration.request.js";
import { integrationIdParamsSchema } from "../src/modules/integrations/dto/integration-id.params.js";
import { listIntegrationsQuerySchema } from "../src/modules/integrations/dto/list-integrations.query.js";
import { updateIntegrationRequestSchema } from "../src/modules/integrations/dto/update-integration.request.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";

const secret = new TextEncoder().encode("test-main-application-secret");

const createToken = async (claims: Record<string, unknown>): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime("1h").sign(secret);

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const sample: Integration = {
  integrationId: "int-1",
  companyId: "company-1",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  authenticationType: "BEARER",
  credentials: { bearerToken: "secret-token" },
  injectSettings: false,
  settingsPath: null,
  swaggerHash: "internal-hash-should-never-be-exposed",
  status: "ACTIVE",
  lastSyncedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
};

const sendRequest = async (
  app: express.Express,
  method: "GET" | "POST" | "PATCH",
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
      method,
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

const validCreateBody = {
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  authenticationType: "NONE",
  injectSettings: false
};

test("POST /integrations - creates an integration, scopes companyId to the JWT, and never returns internal fields", async () => {
  const app = express();
  app.use(express.json());

  let capturedCompanyId: string | undefined;
  const fakeUseCase = {
    execute: async (input: { companyId: string }) => {
      capturedCompanyId = input.companyId;
      return sample;
    }
  };

  app.post(
    "/integrations",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:create", { checkPermission: alwaysAllow }),
    validateRequest({ body: createIntegrationRequestSchema }),
    createIntegrationController(fakeUseCase)
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "POST", "/integrations", { token, body: validCreateBody });

  assert.equal(response.status, 201);
  assert.equal(response.data.success, true);
  assert.equal(capturedCompanyId, "company-1");
  assert.equal(response.data.data.integrationId, "int-1");
  assert.equal("credentials" in response.data.data, false);
  assert.equal("swaggerHash" in response.data.data, false);
  assert.equal(response.data.data.hasCredentials, true);
});

test("POST /integrations - rejects a companyId supplied in the body (unknown field)", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/integrations",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:create", { checkPermission: alwaysAllow }),
    validateRequest({ body: createIntegrationRequestSchema }),
    createIntegrationController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "POST", "/integrations", {
    token,
    body: { ...validCreateBody, companyId: "attacker-supplied-company" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
});

test("POST /integrations - missing/invalid JWT returns 401 before authorization or validation run", async () => {
  const app = express();
  app.use(express.json());

  let authorizationCalled = false;
  app.post(
    "/integrations",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:create", {
      checkPermission: { execute: async () => { authorizationCalled = true; return true; } }
    }),
    validateRequest({ body: createIntegrationRequestSchema }),
    createIntegrationController({ execute: async () => sample })
  );

  const response = await sendRequest(app, "POST", "/integrations", { body: validCreateBody });

  assert.equal(response.status, 401);
  assert.equal(authorizationCalled, false);
});

test("POST /integrations - insufficient permission returns 403 before validation runs", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/integrations",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:create", { checkPermission: alwaysDeny }),
    validateRequest({ body: createIntegrationRequestSchema }),
    createIntegrationController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const response = await sendRequest(app, "POST", "/integrations", { token, body: { garbage: true } });

  assert.equal(response.status, 403);
});

test("POST /integrations - invalid body returns 400 VALIDATION_ERROR with field details", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/integrations",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:create", { checkPermission: alwaysAllow }),
    validateRequest({ body: createIntegrationRequestSchema }),
    createIntegrationController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "POST", "/integrations", {
    token,
    body: { ...validCreateBody, baseApiUrl: "not-a-url" }
  });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
  assert.ok(response.data.error.fields["body.baseApiUrl"]);
});

test("GET /integrations - lists integrations with pagination metadata", async () => {
  const app = express();
  app.use(express.json());

  app.get(
    "/integrations",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:view", { checkPermission: alwaysAllow }),
    validateRequest({ query: listIntegrationsQuerySchema }),
    listIntegrationsController({
      execute: async () => ({ items: [sample], total: 1, page: 1, limit: 20, totalPages: 1 })
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Manager" });
  const response = await sendRequest(app, "GET", "/integrations", { token });

  assert.equal(response.status, 200);
  assert.equal(response.data.data.length, 1);
  assert.deepEqual(response.data.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
});

test("GET /integrations/:integrationId - returns 404 NOT_FOUND when the use case throws", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");
  const { ERROR_CODES } = await import("../src/shared/errors/error-codes.js");

  const app = express();
  app.use(express.json());

  app.get(
    "/integrations/:integrationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: integrationIdParamsSchema }),
    getIntegrationController({
      execute: async () => {
        throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Manager" });
  const response = await sendRequest(app, "GET", "/integrations/missing-id", { token });

  assert.equal(response.status, 404);
  assert.equal(response.data.error.code, "NOT_FOUND");
});

test("PATCH /integrations/:integrationId - updates and returns the integration", async () => {
  const app = express();
  app.use(express.json());

  let capturedInput: unknown;
  app.patch(
    "/integrations/:integrationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:update", { checkPermission: alwaysAllow }),
    validateRequest({ params: integrationIdParamsSchema, body: updateIntegrationRequestSchema }),
    updateIntegrationController({
      execute: async (input) => {
        capturedInput = input;
        return { ...sample, applicationName: "Renamed" };
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "PATCH", "/integrations/int-1", {
    token,
    body: { applicationName: "Renamed" }
  });

  assert.equal(response.status, 200);
  assert.equal(response.data.data.applicationName, "Renamed");
  assert.deepEqual(capturedInput, {
    companyId: "company-1",
    // Milestone 20: the acting user is carried into the use case so the
    // activity log can attribute the update. Like companyId, it comes from the
    // verified token and never from the request.
    userId: "user-1",
    integrationId: "int-1",
    applicationName: "Renamed",
    // Milestone 42: a PATCH that does not mention allowedOrigins leaves the
    // stored list alone, so the use case receives undefined rather than [].
    allowedOrigins: undefined,
    applicationType: undefined,
    baseApiUrl: undefined,
    swaggerUrl: undefined,
    authenticationType: undefined,
    credentials: undefined,
    injectSettings: undefined,
    settingsPath: undefined
  });
});

test("PATCH /integrations/:integrationId/activate - activates the integration", async () => {
  const app = express();
  app.use(express.json());

  app.patch(
    "/integrations/:integrationId/activate",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:activate", { checkPermission: alwaysAllow }),
    validateRequest({ params: integrationIdParamsSchema }),
    activateIntegrationController({ execute: async () => ({ ...sample, status: "ACTIVE" }) })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "PATCH", "/integrations/int-1/activate", { token });

  assert.equal(response.status, 200);
  assert.equal(response.data.data.status, "ACTIVE");
});

test("PATCH /integrations/:integrationId/deactivate - Manager role is forbidden (only Super Admin/Admin have this permission)", async () => {
  const app = express();
  app.use(express.json());

  app.patch(
    "/integrations/:integrationId/deactivate",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:deactivate", { checkPermission: alwaysDeny }),
    validateRequest({ params: integrationIdParamsSchema }),
    deactivateIntegrationController({ execute: async () => ({ ...sample, status: "INACTIVE" }) })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Manager" });
  const response = await sendRequest(app, "PATCH", "/integrations/int-1/deactivate", { token });

  assert.equal(response.status, 403);
});

test("GET /integrations/:integrationId/status - returns status without internal fields", async () => {
  const app = express();
  app.use(express.json());

  app.get(
    "/integrations/:integrationId/status",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: integrationIdParamsSchema }),
    getIntegrationStatusController({
      execute: async () => ({ integrationId: "int-1", status: "ACTIVE", lastSyncedAt: null })
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Manager" });
  const response = await sendRequest(app, "GET", "/integrations/int-1/status", { token });

  assert.equal(response.status, 200);
  assert.deepEqual(response.data.data, { integrationId: "int-1", status: "ACTIVE", lastSyncedAt: null });
});

test("POST /integrations/:integrationId/test-connection - returns 200 with a failed result as data, not an HTTP error", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/integrations/:integrationId/test-connection",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:test-connection", { checkPermission: alwaysAllow }),
    validateRequest({ params: integrationIdParamsSchema }),
    testConnectionController({
      execute: async () => ({ success: false, statusCode: 401, message: "Credentials rejected." })
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "POST", "/integrations/int-1/test-connection", { token });

  assert.equal(response.status, 200);
  assert.equal(response.data.success, true);
  assert.deepEqual(response.data.data, { success: false, statusCode: 401, message: "Credentials rejected." });
});
