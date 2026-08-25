import assert from "node:assert/strict";
import test from "node:test";

import express from "express";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import {
  activateAiRoleController,
  createAiRoleController,
  deactivateAiRoleController,
  getAiRoleController,
  listAiRolesController,
  updateAiRoleController
} from "../src/modules/ai-roles/controller/ai-role.controller.js";
import { createAiRoleRequestSchema } from "../src/modules/ai-roles/dto/create-ai-role.request.js";
import { listAiRolesQuerySchema } from "../src/modules/ai-roles/dto/list-ai-roles.query.js";
import { roleIdParamsSchema } from "../src/modules/ai-roles/dto/role-id.params.js";
import { updateAiRoleRequestSchema } from "../src/modules/ai-roles/dto/update-ai-role.request.js";
import type { AiRole } from "../src/modules/ai-roles/domain/entities/ai-role.entity.js";
import type { CreateAiRoleInput } from "../src/modules/ai-roles/usecase/create-ai-role.usecase.js";
import type { ListAiRolesInput } from "../src/modules/ai-roles/usecase/list-ai-roles.usecase.js";
import type { UpdateAiRoleInput } from "../src/modules/ai-roles/usecase/update-ai-role.usecase.js";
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

const sample: AiRole = {
  aiRoleId: "role-1",
  companyId: "company-1",
  roleName: "Warehouse Supervisor",
  mappedMainRole: "WarehouseSupervisor",
  isActive: true,
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T10:00:00.000Z"
};

const expectedResponse = {
  aiRoleId: "role-1",
  roleName: "Warehouse Supervisor",
  mappedMainRole: "WarehouseSupervisor",
  isActive: true,
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T10:00:00.000Z"
};

const appWith = (register: (app: express.Express) => void): express.Express => {
  const app = express();
  app.use(express.json());
  register(app);
  app.use(errorMiddleware);

  return app;
};

const createApp = (
  execute: (input: CreateAiRoleInput) => Promise<AiRole>,
  checkPermission: PermissionChecker = alwaysAllow
): express.Express =>
  appWith((app) => {
    app.post(
      "/roles",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("role:create", { checkPermission }),
      validateRequest({ body: createAiRoleRequestSchema }),
      createAiRoleController({ execute })
    );
  });

const listApp = (
  execute: (input: ListAiRolesInput) => Promise<{
    items: AiRole[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>,
  checkPermission: PermissionChecker = alwaysAllow
): express.Express =>
  appWith((app) => {
    app.get(
      "/roles",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("role:view", { checkPermission }),
      validateRequest({ query: listAiRolesQuerySchema }),
      listAiRolesController({ execute })
    );
  });

/* ------------------------------------------------------------ POST /roles */

test("POST /roles - returns 201 and the role response DTO", async () => {
  const app = createApp(async () => sample);

  const response = await request(app, "/roles", {
    method: "POST",
    token: await adminToken(),
    body: { roleName: "Warehouse Supervisor", mappedMainRole: "WarehouseSupervisor" }
  });

  assert.equal(response.status, 201);
  assert.equal(response.json.success, true);
  assert.equal(response.json.message, "AI role created successfully");
  // companyId never leaves the backend — it could only echo the caller's token.
  assert.deepEqual(response.json.data, expectedResponse);
});

test("POST /roles - companyId always comes from the token, never from the body", async () => {
  let captured: CreateAiRoleInput | undefined;
  const app = createApp(async (input) => {
    captured = input;

    return sample;
  });

  const rejected = await request(app, "/roles", {
    method: "POST",
    token: await adminToken(),
    body: { roleName: "X", mappedMainRole: "Y", companyId: "company-2" }
  });

  assert.equal(rejected.status, 400, "a companyId in the body must be rejected, not ignored");
  assert.equal(captured, undefined);

  await request(app, "/roles", {
    method: "POST",
    token: await adminToken(),
    body: { roleName: "X", mappedMainRole: "Y" }
  });

  assert.equal(captured?.companyId, "company-1");
});

test("POST /roles - isActive cannot be set through the body", async () => {
  const app = createApp(async () => sample);

  const response = await request(app, "/roles", {
    method: "POST",
    token: await adminToken(),
    body: { roleName: "X", mappedMainRole: "Y", isActive: false }
  });

  assert.equal(response.status, 400);
  assert.equal(response.json.error.code, "VALIDATION_ERROR");
});

test("POST /roles - a missing or blank field is a 400 naming it", async () => {
  const app = createApp(async () => sample);
  const token = await adminToken();

  const missing = await request(app, "/roles", { method: "POST", token, body: { roleName: "X" } });
  const blank = await request(app, "/roles", { method: "POST", token, body: { roleName: "  ", mappedMainRole: "Y" } });

  assert.equal(missing.status, 400);
  assert.ok(missing.json.error.fields["body.mappedMainRole"]);
  assert.equal(blank.status, 400);
  assert.equal(blank.json.error.fields["body.roleName"], "roleName is required");
});

test("POST /roles - 403 when role:create is not granted, before the use case runs", async () => {
  let called = false;
  const app = createApp(async () => {
    called = true;

    return sample;
  }, alwaysDeny);

  const response = await request(app, "/roles", {
    method: "POST",
    token: await adminToken(),
    body: { roleName: "X", mappedMainRole: "Y" }
  });

  assert.equal(response.status, 403);
  assert.equal(response.json.error.code, "FORBIDDEN");
  assert.equal(called, false);
});

test("POST /roles - 401 before authorization is even consulted", async () => {
  let checked = false;
  const app = createApp(async () => sample, {
    execute: async () => {
      checked = true;

      return true;
    }
  });

  const response = await request(app, "/roles", {
    method: "POST",
    body: { roleName: "X", mappedMainRole: "Y" }
  });

  assert.equal(response.status, 401);
  assert.equal(checked, false);
});

test("POST /roles - a 409 from the use case is returned in the standard envelope", async () => {
  const app = createApp(async () => {
    throw new AppError("\"Admin\" is a predefined role name and cannot be used for a custom AI role.", 409, ERROR_CODES.CONFLICT);
  });

  const response = await request(app, "/roles", {
    method: "POST",
    token: await adminToken(),
    body: { roleName: "Admin", mappedMainRole: "Admin" }
  });

  assert.equal(response.status, 409);
  assert.deepEqual(response.json, {
    success: false,
    message: '"Admin" is a predefined role name and cannot be used for a custom AI role.',
    error: { code: "CONFLICT" }
  });
});

/* ------------------------------------------------------------- GET /roles */

test("GET /roles - returns the list envelope with pagination", async () => {
  const app = listApp(async () => ({ items: [sample], total: 1, page: 1, limit: 20, totalPages: 1 }));

  const response = await request(app, "/roles", { token: await adminToken() });

  assert.equal(response.status, 200);
  assert.equal(response.json.message, "AI roles fetched successfully");
  assert.deepEqual(response.json.data, [expectedResponse]);
  assert.deepEqual(response.json.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
});

test("GET /roles - a companyId query parameter is rejected, not honoured", async () => {
  let called = false;
  const app = listApp(async () => {
    called = true;

    return { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };
  });

  const response = await request(app, "/roles?companyId=company-2", { token: await adminToken() });

  assert.equal(response.status, 400);
  assert.equal(called, false);
});

test("GET /roles - isActive=false is not coerced to true", async () => {
  let captured: ListAiRolesInput | undefined;
  const app = listApp(async (input) => {
    captured = input;

    return { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };
  });

  await request(app, "/roles?isActive=false", { token: await adminToken() });

  assert.equal(captured?.isActive, false);
});

test("GET /roles - an invalid isActive or page is a 400", async () => {
  const app = listApp(async () => ({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 }));
  const token = await adminToken();

  const badFlag = await request(app, "/roles?isActive=yes", { token });
  const badPage = await request(app, "/roles?page=0", { token });
  const badLimit = await request(app, "/roles?limit=101", { token });

  assert.equal(badFlag.status, 400);
  assert.equal(badFlag.json.error.fields["query.isActive"], "isActive must be true or false");
  assert.equal(badPage.status, 400);
  assert.equal(badLimit.status, 400);
});

/* -------------------------------------------------- GET / PATCH /roles/:id */

test("GET /roles/:roleId - returns the role and propagates a 404", async () => {
  const found = appWith((app) => {
    app.get(
      "/roles/:roleId",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("role:view", { checkPermission: alwaysAllow }),
      validateRequest({ params: roleIdParamsSchema }),
      getAiRoleController({ execute: async () => sample })
    );
  });
  const missing = appWith((app) => {
    app.get(
      "/roles/:roleId",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("role:view", { checkPermission: alwaysAllow }),
      validateRequest({ params: roleIdParamsSchema }),
      getAiRoleController({
        execute: async () => {
          throw new AppError("AI role not found.", 404, ERROR_CODES.NOT_FOUND);
        }
      })
    );
  });
  const token = await adminToken();

  const ok = await request(found, "/roles/role-1", { token });
  const notFound = await request(missing, "/roles/role-9", { token });

  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.data, expectedResponse);
  assert.equal(notFound.status, 404);
  assert.equal(notFound.json.error.code, "NOT_FOUND");
});

test("PATCH /roles/:roleId - passes the role id from the route and the fields from the body", async () => {
  let captured: UpdateAiRoleInput | undefined;
  const app = appWith((application) => {
    application.patch(
      "/roles/:roleId",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("role:update", { checkPermission: alwaysAllow }),
      validateRequest({ params: roleIdParamsSchema, body: updateAiRoleRequestSchema }),
      updateAiRoleController({
        execute: async (input) => {
          captured = input;

          return sample;
        }
      })
    );
  });

  const response = await request(app, "/roles/role-1", {
    method: "PATCH",
    token: await adminToken(),
    body: { roleName: "Warehouse Lead" }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(captured, { companyId: "company-1", aiRoleId: "role-1", roleName: "Warehouse Lead" });
});

test("PATCH /roles/:roleId - an empty body is a 400, and isActive is not accepted", async () => {
  const app = appWith((application) => {
    application.patch(
      "/roles/:roleId",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("role:update", { checkPermission: alwaysAllow }),
      validateRequest({ params: roleIdParamsSchema, body: updateAiRoleRequestSchema }),
      updateAiRoleController({ execute: async () => sample })
    );
  });
  const token = await adminToken();

  const empty = await request(app, "/roles/role-1", { method: "PATCH", token, body: {} });
  const activation = await request(app, "/roles/role-1", { method: "PATCH", token, body: { isActive: false } });

  assert.equal(empty.status, 400);
  assert.equal(activation.status, 400, "activation has its own route and permission");
});

/* ------------------------------------------------ activate / deactivate */

test("PATCH /roles/:roleId/activate and /deactivate - each returns its own message", async () => {
  const build = (
    path: string,
    permission: string,
    controller: express.RequestHandler
  ): express.Express =>
    appWith((app) => {
      app.patch(
        path,
        authenticateJwt({ verificationKey: testJwtSecret }),
        requirePermission(permission, { checkPermission: alwaysAllow }),
        validateRequest({ params: roleIdParamsSchema }),
        controller
      );
    });

  const token = await adminToken();

  const activated = await request(
    build("/roles/:roleId/activate", "role:activate", activateAiRoleController({ execute: async () => sample })),
    "/roles/role-1/activate",
    { method: "PATCH", token }
  );
  const deactivated = await request(
    build(
      "/roles/:roleId/deactivate",
      "role:deactivate",
      deactivateAiRoleController({ execute: async () => ({ ...sample, isActive: false }) })
    ),
    "/roles/role-1/deactivate",
    { method: "PATCH", token }
  );

  assert.equal(activated.status, 200);
  assert.equal(activated.json.message, "AI role activated successfully");
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.json.message, "AI role deactivated successfully");
  assert.equal(deactivated.json.data.isActive, false);
});

test("activate - each route enforces its own frozen permission", async () => {
  let requested: string | undefined;
  const app = appWith((application) => {
    application.patch(
      "/roles/:roleId/activate",
      authenticateJwt({ verificationKey: testJwtSecret }),
      requirePermission("role:activate", {
        checkPermission: {
          execute: async (input) => {
            requested = input.permission;

            return false;
          }
        }
      }),
      validateRequest({ params: roleIdParamsSchema }),
      activateAiRoleController({ execute: async () => sample })
    );
  });

  const response = await request(app, "/roles/role-1/activate", { method: "PATCH", token: await adminToken() });

  assert.equal(response.status, 403);
  assert.equal(requested, "role:activate");
});
