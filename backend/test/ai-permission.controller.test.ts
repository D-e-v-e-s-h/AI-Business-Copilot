import assert from "node:assert/strict";
import test from "node:test";

import express from "express";

import {
  getRolePermissionsController,
  listAvailablePermissionsController,
  updateRolePermissionsController
} from "../src/modules/ai-permissions/controller/ai-permission.controller.js";
import { AVAILABLE_PERMISSIONS } from "../src/modules/ai-permissions/domain/constants/available-permissions.js";
import { noQueryParametersSchema } from "../src/modules/ai-permissions/dto/no-query-parameters.query.js";
import { roleIdParamsSchema } from "../src/modules/ai-permissions/dto/role-id.params.js";
import { updateRolePermissionsRequestSchema } from "../src/modules/ai-permissions/dto/update-role-permissions.request.js";
import type { AiPermission } from "../src/modules/ai-permissions/domain/entities/ai-permission.entity.js";
import type { UpdateRolePermissionsInput } from "../src/modules/ai-permissions/usecase/update-role-permissions.usecase.js";
import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { ERROR_CODES } from "../src/shared/errors/error-codes.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { createToken, testJwtSecret } from "./helpers/fixtures.js";
import { request } from "./helpers/http.js";

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const adminToken = (): Promise<string> =>
  createToken({ userId: "usr_001", companyId: "company-1", role: "Super Admin" });

const stored: AiPermission = {
  permissionId: "perm-1",
  roleId: "role-1",
  companyId: "company-1",
  permissions: ["analytics:view", "integration:view"],
  isActive: true,
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T11:00:00.000Z"
};

const appWith = (register: (app: express.Express) => void): express.Express => {
  const app = express();
  app.use(express.json());
  register(app);
  app.use(errorMiddleware);

  return app;
};

/* ------------------------------------------------------ GET /permissions */

const availableApp = (checkPermission: PermissionChecker = alwaysAllow): express.Express =>
  appWith((app) => {
    app.get(
      "/permissions",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("permission:view", { checkPermission }),
      validateRequest({ query: noQueryParametersSchema }),
      listAvailablePermissionsController({ execute: async () => AVAILABLE_PERMISSIONS })
    );
  });

test("GET /permissions - returns the frozen vocabulary", async () => {
  const response = await request(availableApp(), "/permissions", { token: await adminToken() });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Available AI permissions fetched successfully");
  assert.deepEqual(response.json.data, [...AVAILABLE_PERMISSIONS]);
  assert.equal(response.json.data.length, 25);
});

test("GET /permissions - takes no query parameters", async () => {
  const response = await request(availableApp(), "/permissions?page=1", { token: await adminToken() });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
});

test("GET /permissions - 403 without permission:view, 401 without a token", async () => {
  const denied = await request(availableApp(alwaysDeny), "/permissions", { token: await adminToken() });
  const anonymous = await request(availableApp(), "/permissions");

  assert.equal(denied.status, 403);
  assert.equal(anonymous.status, 401);
});

/* -------------------------------------------- GET /roles/:roleId/permissions */

test("GET /roles/:roleId/permissions - returns the role's permissions without internal fields", async () => {
  const app = appWith((application) => {
    application.get(
      "/roles/:roleId/permissions",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("permission:view", { checkPermission: alwaysAllow }),
      validateRequest({ params: roleIdParamsSchema }),
      getRolePermissionsController({
        execute: async () => ({
          roleId: "role-1",
          permissions: ["analytics:view"],
          createdAt: "2026-08-25T10:00:00.000Z",
          updatedAt: "2026-08-25T11:00:00.000Z"
        })
      })
    );
  });

  const response = await request(app, "/roles/role-1/permissions", { token: await adminToken() });

  assert.equal(response.status, 200);
  // Neither the internal document id nor companyId/isActive is exposed.
  assert.deepEqual(response.json.data, {
    roleId: "role-1",
    permissions: ["analytics:view"],
    createdAt: "2026-08-25T10:00:00.000Z",
    updatedAt: "2026-08-25T11:00:00.000Z"
  });
});

test("GET /roles/:roleId/permissions - a 404 from the role lookup is propagated", async () => {
  const app = appWith((application) => {
    application.get(
      "/roles/:roleId/permissions",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("permission:view", { checkPermission: alwaysAllow }),
      validateRequest({ params: roleIdParamsSchema }),
      getRolePermissionsController({
        execute: async () => {
          throw new AppError("AI role not found.", 404, ERROR_CODES.NOT_FOUND);
        }
      })
    );
  });

  const response = await request(app, "/roles/role-9/permissions", { token: await adminToken() });

  assert.equal(response.status, 404);
  assert.equal(response.json.error.code, "NOT_FOUND");
});

/* ------------------------------------------ PATCH /roles/:roleId/permissions */

const updateApp = (
  execute: (input: UpdateRolePermissionsInput) => Promise<AiPermission>,
  checkPermission: PermissionChecker = alwaysAllow
): express.Express =>
  appWith((app) => {
    app.patch(
      "/roles/:roleId/permissions",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("permission:update", { checkPermission }),
      validateRequest({ params: roleIdParamsSchema, body: updateRolePermissionsRequestSchema }),
      updateRolePermissionsController({ execute })
    );
  });

test("PATCH /roles/:roleId/permissions - returns the updated set and takes ownership from the token", async () => {
  let captured: UpdateRolePermissionsInput | undefined;
  const app = updateApp(async (input) => {
    captured = input;

    return stored;
  });

  const response = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    token: await adminToken(),
    body: { permissions: ["analytics:view", "integration:view"] }
  });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "Role permissions updated successfully");
  assert.deepEqual(response.json.data, {
    roleId: "role-1",
    permissions: ["analytics:view", "integration:view"],
    createdAt: "2026-08-25T10:00:00.000Z",
    updatedAt: "2026-08-25T11:00:00.000Z"
  });
  assert.deepEqual(captured, {
    companyId: "company-1",
    roleId: "role-1",
    permissions: ["analytics:view", "integration:view"]
  });
});

test("PATCH /roles/:roleId/permissions - an unknown permission is rejected before the use case runs", async () => {
  let called = false;
  const app = updateApp(async () => {
    called = true;

    return stored;
  });
  const token = await adminToken();

  const illustrative = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    token,
    body: { permissions: ["ai:chat"] }
  });
  const typo = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    token,
    body: { permissions: ["analytics:veiw"] }
  });

  assert.equal(illustrative.status, 400);
  assert.equal(illustrative.json.error.code, "VALIDATION_ERROR");
  assert.ok(illustrative.json.error.fields["body.permissions.0"]);
  assert.equal(typo.status, 400);
  assert.equal(called, false);
});

test("PATCH /roles/:roleId/permissions - an empty array is accepted as a full revocation", async () => {
  let captured: UpdateRolePermissionsInput | undefined;
  const app = updateApp(async (input) => {
    captured = input;

    return { ...stored, permissions: [] };
  });

  const response = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    token: await adminToken(),
    body: { permissions: [] }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(captured?.permissions, []);
  assert.deepEqual(response.json.data.permissions, []);
});

test("PATCH /roles/:roleId/permissions - unknown body fields and a missing array are 400", async () => {
  const app = updateApp(async () => stored);
  const token = await adminToken();

  const extra = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    token,
    body: { permissions: ["analytics:view"], companyId: "company-2" }
  });
  const missing = await request(app, "/roles/role-1/permissions", { method: "PATCH", token, body: {} });
  const wrongType = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    token,
    body: { permissions: "analytics:view" }
  });

  assert.equal(extra.status, 400);
  assert.equal(missing.status, 400);
  assert.equal(wrongType.status, 400);
});

test("PATCH /roles/:roleId/permissions - 403 without permission:update", async () => {
  let called = false;
  const app = updateApp(async () => {
    called = true;

    return stored;
  }, alwaysDeny);

  const response = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    token: await adminToken(),
    body: { permissions: ["analytics:view"] }
  });

  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test("PATCH /roles/:roleId/permissions - 401 before authorization", async () => {
  let checked = false;
  const app = updateApp(async () => stored, {
    execute: async () => {
      checked = true;

      return true;
    }
  });

  const response = await request(app, "/roles/role-1/permissions", {
    method: "PATCH",
    body: { permissions: ["analytics:view"] }
  });

  assert.equal(response.status, 401);
  assert.equal(checked, false);
});
