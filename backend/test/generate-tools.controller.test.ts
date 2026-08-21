import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import { generateToolsController } from "../src/modules/integrations/controller/integration.controller.js";
import { integrationIdParamsSchema } from "../src/modules/integrations/dto/integration-id.params.js";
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
  authenticationType: "NONE",
  credentials: null,
  injectSettings: false,
  settingsPath: null,
  swaggerHash: "abc123",
  status: "ACTIVE",
  lastSyncedAt: "2026-01-02T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z"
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
      method: "POST",
      headers: options.token ? { Authorization: `Bearer ${options.token}` } : undefined
    });

    return { status: response.status, data: await response.json() };
  } finally {
    server.close();
    await once(server, "close");
  }
};

const mountRoute = (checkPermission: PermissionChecker, useCase: Parameters<typeof generateToolsController>[0]) => {
  const app = express();
  app.use(express.json());
  app.post(
    "/integrations/:integrationId/generate-tools",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("integration:generate-tools", { checkPermission }),
    validateRequest({ params: integrationIdParamsSchema }),
    generateToolsController(useCase)
  );

  return app;
};

test("POST .../generate-tools - returns 200 with the updated integration and generated tools", async () => {
  const tool = {
    toolId: "tool-1",
    toolName: "getLowStockProducts",
    description: "Returns all products below minimum stock",
    endpoint: "/products/low-stock",
    method: "GET",
    parameters: [],
    keywords: ["low", "stock"],
    applicationId: "int-1"
  };
  const app = mountRoute(alwaysAllow, {
    execute: async () => ({ integration: sample, tools: [tool] })
  });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "/integrations/int-1/generate-tools", { token });

  assert.equal(response.status, 200);
  assert.equal(response.data.success, true);
  assert.equal(response.data.data.toolsGenerated, 1);
  assert.deepEqual(response.data.data.tools, [tool]);
  assert.equal(response.data.data.integration.status, "ACTIVE");
  assert.equal("credentials" in response.data.data.integration, false);
});

test("POST .../generate-tools - missing/invalid JWT returns 401", async () => {
  const app = mountRoute(alwaysAllow, { execute: async () => ({ integration: sample, tools: [] }) });

  const response = await sendRequest(app, "/integrations/int-1/generate-tools");

  assert.equal(response.status, 401);
});

test("POST .../generate-tools - Manager role is forbidden (only Super Admin/Admin have integration:generate-tools)", async () => {
  const app = mountRoute(alwaysDeny, { execute: async () => ({ integration: sample, tools: [] }) });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Manager" });
  const response = await sendRequest(app, "/integrations/int-1/generate-tools", { token });

  assert.equal(response.status, 403);
});

test("POST .../generate-tools - propagates a 404 NOT_FOUND from the use case", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");
  const { ERROR_CODES } = await import("../src/shared/errors/error-codes.js");

  const app = mountRoute(alwaysAllow, {
    execute: async () => {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }
  });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "/integrations/missing-id/generate-tools", { token });

  assert.equal(response.status, 404);
  assert.equal(response.data.error.code, "NOT_FOUND");
});

test("POST .../generate-tools - propagates a 400 VALIDATION_ERROR from a Swagger download/validation failure", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");
  const { ERROR_CODES } = await import("../src/shared/errors/error-codes.js");

  const app = mountRoute(alwaysAllow, {
    execute: async () => {
      throw new AppError("Failed to download the Swagger/OpenAPI document: network error", 400, ERROR_CODES.VALIDATION_ERROR);
    }
  });

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const response = await sendRequest(app, "/integrations/int-1/generate-tools", { token });

  assert.equal(response.status, 400);
  assert.equal(response.data.error.code, "VALIDATION_ERROR");
});
