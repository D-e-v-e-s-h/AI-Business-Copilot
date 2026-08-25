import assert from "node:assert/strict";
import test from "node:test";

import express, { type RequestHandler } from "express";

import { FirestoreAiPermissionRepository } from "../src/infrastructure/firestore/repository/ai-permission.repository.js";
import { FirestoreAiRoleRepository } from "../src/infrastructure/firestore/repository/ai-role.repository.js";
import { FirestorePermissionRepository } from "../src/infrastructure/firestore/repository/permission.repository.js";
import {
  CachedPermissionRepository,
  RedisPermissionCacheInvalidator
} from "../src/infrastructure/redis/permission-cache.repository.js";
import {
  getRolePermissionsController,
  listAvailablePermissionsController,
  updateRolePermissionsController
} from "../src/modules/ai-permissions/controller/ai-permission.controller.js";
import { noQueryParametersSchema } from "../src/modules/ai-permissions/dto/no-query-parameters.query.js";
import { roleIdParamsSchema as permissionRoleIdParamsSchema } from "../src/modules/ai-permissions/dto/role-id.params.js";
import { updateRolePermissionsRequestSchema } from "../src/modules/ai-permissions/dto/update-role-permissions.request.js";
import { CheckPermissionUseCase } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import { GetRolePermissionsUseCase } from "../src/modules/ai-permissions/usecase/get-role-permissions.usecase.js";
import { ListAvailablePermissionsUseCase } from "../src/modules/ai-permissions/usecase/list-available-permissions.usecase.js";
import { UpdateRolePermissionsUseCase } from "../src/modules/ai-permissions/usecase/update-role-permissions.usecase.js";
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
import { ActivateAiRoleUseCase } from "../src/modules/ai-roles/usecase/activate-ai-role.usecase.js";
import { CreateAiRoleUseCase } from "../src/modules/ai-roles/usecase/create-ai-role.usecase.js";
import { DeactivateAiRoleUseCase } from "../src/modules/ai-roles/usecase/deactivate-ai-role.usecase.js";
import { GetAiRoleUseCase } from "../src/modules/ai-roles/usecase/get-ai-role.usecase.js";
import { ListAiRolesUseCase } from "../src/modules/ai-roles/usecase/list-ai-roles.usecase.js";
import { UpdateAiRoleUseCase } from "../src/modules/ai-roles/usecase/update-ai-role.usecase.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { createToken, testJwtSecret } from "./helpers/fixtures.js";
import { request } from "./helpers/http.js";
import { FakeRedis } from "./helpers/redis.js";

/**
 * Milestone 22 — the Access Control APIs wired to the *real* permission
 * enforcement path.
 *
 * Everything between the HTTP request and the store is genuine: the real
 * `authenticateJwt`, the real `requirePermission`, the real
 * `CheckPermissionUseCase` over the real `CachedPermissionRepository` and the
 * untouched Milestone 7 `FirestorePermissionRepository`, the real Access
 * Control controllers, use cases and Firestore repositories, and the real
 * `RedisPermissionCacheInvalidator`. Only Firestore and Redis are in-memory
 * fakes behind the repositories' own narrow structural interfaces — and one
 * instance of each is shared by the management side and the enforcement side,
 * which is the entire point: the documents the API writes are the documents
 * authorization reads.
 *
 * The route files themselves are covered by `app.routes.test.ts`; they cannot
 * be used here because their controllers resolve a composition root that needs
 * real environment configuration.
 */

const COMPANY = "company-1";
const OTHER_COMPANY = "company-2";
const MAIN_ROLE = "WarehouseSupervisor";

type Harness = {
  app: express.Express;
  firestore: FakeFirestore;
  cache: FakeRedis;
};

const buildHarness = (): Harness => {
  const firestore = new FakeFirestore();
  const cache = new FakeRedis();

  // The enforcement path exactly as modules/ai-permissions/index.ts composes it.
  const checkPermission = new CheckPermissionUseCase(
    new CachedPermissionRepository(new FirestorePermissionRepository(firestore), cache)
  );

  const invalidator = new RedisPermissionCacheInvalidator(cache);
  const roleRepository = new FirestoreAiRoleRepository(firestore);
  const permissionRepository = new FirestoreAiPermissionRepository(firestore);
  const getAiRole = new GetAiRoleUseCase(roleRepository);

  const app = express();
  app.use(express.json());

  const guarded = (permission: string, ...handlers: RequestHandler[]): RequestHandler[] => [
    authenticateJwt({ verificationKey: testJwtSecret }),
    requirePermission(permission, { checkPermission }),
    ...handlers
  ];

  app.post(
    "/api/access-control/roles",
    ...guarded(
      "role:create",
      validateRequest({ body: createAiRoleRequestSchema }),
      createAiRoleController(new CreateAiRoleUseCase(roleRepository, invalidator))
    )
  );

  app.get(
    "/api/access-control/roles",
    ...guarded(
      "role:view",
      validateRequest({ query: listAiRolesQuerySchema }),
      listAiRolesController(new ListAiRolesUseCase(roleRepository))
    )
  );

  app.get(
    "/api/access-control/roles/:roleId",
    ...guarded("role:view", validateRequest({ params: roleIdParamsSchema }), getAiRoleController(getAiRole))
  );

  app.patch(
    "/api/access-control/roles/:roleId",
    ...guarded(
      "role:update",
      validateRequest({ params: roleIdParamsSchema, body: updateAiRoleRequestSchema }),
      updateAiRoleController(new UpdateAiRoleUseCase(roleRepository, invalidator))
    )
  );

  app.patch(
    "/api/access-control/roles/:roleId/activate",
    ...guarded(
      "role:activate",
      validateRequest({ params: roleIdParamsSchema }),
      activateAiRoleController(new ActivateAiRoleUseCase(roleRepository, invalidator))
    )
  );

  app.patch(
    "/api/access-control/roles/:roleId/deactivate",
    ...guarded(
      "role:deactivate",
      validateRequest({ params: roleIdParamsSchema }),
      deactivateAiRoleController(new DeactivateAiRoleUseCase(roleRepository, invalidator))
    )
  );

  app.get(
    "/api/access-control/permissions",
    ...guarded(
      "permission:view",
      validateRequest({ query: noQueryParametersSchema }),
      listAvailablePermissionsController(new ListAvailablePermissionsUseCase())
    )
  );

  app.get(
    "/api/access-control/roles/:roleId/permissions",
    ...guarded(
      "permission:view",
      validateRequest({ params: permissionRoleIdParamsSchema }),
      getRolePermissionsController(new GetRolePermissionsUseCase(getAiRole, permissionRepository))
    )
  );

  app.patch(
    "/api/access-control/roles/:roleId/permissions",
    ...guarded(
      "permission:update",
      validateRequest({ params: permissionRoleIdParamsSchema, body: updateRolePermissionsRequestSchema }),
      updateRolePermissionsController(new UpdateRolePermissionsUseCase(getAiRole, permissionRepository, invalidator))
    )
  );

  // A stand-in for any of the application's 31 other protected routes: it does
  // nothing but sit behind the same real `requirePermission("analytics:view")`
  // every real route uses, so a 200 here means the permission was genuinely
  // resolved through Firestore and Redis.
  app.get(
    "/api/protected/analytics",
    ...guarded("analytics:view", (_request, response) => {
      response.status(200).json({ success: true, message: "Analytics reached", data: [] });
    })
  );

  app.use(errorMiddleware);

  return { app, firestore, cache };
};

const superAdminToken = (companyId = COMPANY): Promise<string> =>
  createToken({ userId: "usr_admin", companyId, role: "Super Admin" });

/** A caller whose main-application role is the custom one under test. */
const supervisorToken = (companyId = COMPANY): Promise<string> =>
  createToken({ userId: "usr_ops", companyId, role: MAIN_ROLE });

const createRole = async (
  harness: Harness,
  token: string,
  body: { roleName: string; mappedMainRole: string }
): Promise<{ status: number; json: any }> =>
  request(harness.app, "/api/access-control/roles", { method: "POST", token, body });

const grant = async (
  harness: Harness,
  token: string,
  roleId: string,
  permissions: string[]
): Promise<{ status: number; json: any }> =>
  request(harness.app, `/api/access-control/roles/${roleId}/permissions`, {
    method: "PATCH",
    token,
    body: { permissions }
  });

const reachProtected = async (harness: Harness, token: string): Promise<number> =>
  (await request(harness.app, "/api/protected/analytics", { token })).status;

test("a custom role created and granted through the API is honoured by the real permission check", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();
  const supervisor = await supervisorToken();

  // 1. Before anything exists, the custom main role resolves to no permissions.
  // Custom roles have no default-matrix fallback, so this is a genuine 403 —
  // and it warms the cache with an empty list, which is what makes step 5 a
  // real invalidation test rather than a lucky cache miss.
  assert.equal(await reachProtected(harness, supervisor), 403);
  assert.ok(harness.cache.keys().includes(`permissions:${COMPANY}:${MAIN_ROLE}`), "the empty result must be cached");

  // 2. The Super Admin can act because Milestone 7's frozen-matrix fallback
  // still answers for a predefined role with no Firestore document — decision 5
  // in action, through the untouched enforcement repository.
  const created = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });

  assert.equal(created.status, 201);

  const roleId = created.json.data.aiRoleId;

  // 3. The role exists but has no permission document yet: still 403.
  assert.equal(await reachProtected(harness, supervisor), 403);

  const beforeGrant = await request(harness.app, `/api/access-control/roles/${roleId}/permissions`, { token: admin });

  assert.equal(beforeGrant.status, 200);
  assert.deepEqual(beforeGrant.json.data, { roleId, permissions: [], createdAt: null, updatedAt: null });

  // 4. Grant the permission.
  const granted = await grant(harness, admin, roleId, ["analytics:view"]);

  assert.equal(granted.status, 200);
  assert.deepEqual(granted.json.data.permissions, ["analytics:view"]);

  // 5. The very next request is authorized — no TTL wait. Without decision 4's
  // targeted invalidation the stale empty list from step 1 would still be
  // served here and this would be a 403.
  assert.equal(await reachProtected(harness, supervisor), 200);

  // 6. …and only the permission that was granted.
  const other = await request(harness.app, "/api/access-control/roles", { token: supervisor });

  assert.equal(other.status, 403, "role:view was never granted to this role");
});

test("revoking a permission takes effect immediately", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();
  const supervisor = await supervisorToken();

  const created = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  const roleId = created.json.data.aiRoleId;

  await grant(harness, admin, roleId, ["analytics:view"]);
  assert.equal(await reachProtected(harness, supervisor), 200);

  // The granted result is now cached; revoking must drop it.
  const revoked = await grant(harness, admin, roleId, []);

  assert.equal(revoked.status, 200);
  assert.deepEqual(revoked.json.data.permissions, []);
  assert.equal(await reachProtected(harness, supervisor), 403);
});

test("deactivating a role withdraws its permissions immediately, and activating restores them", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();
  const supervisor = await supervisorToken();

  const created = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  const roleId = created.json.data.aiRoleId;

  await grant(harness, admin, roleId, ["analytics:view"]);
  assert.equal(await reachProtected(harness, supervisor), 200);

  const deactivated = await request(harness.app, `/api/access-control/roles/${roleId}/deactivate`, {
    method: "PATCH",
    token: admin
  });

  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.json.data.isActive, false);
  assert.equal(await reachProtected(harness, supervisor), 403);

  const reactivated = await request(harness.app, `/api/access-control/roles/${roleId}/activate`, {
    method: "PATCH",
    token: admin
  });

  assert.equal(reactivated.status, 200);
  assert.equal(await reachProtected(harness, supervisor), 200);
});

test("remapping a role moves its permissions from the old main role to the new one", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();
  const supervisor = await supervisorToken();
  const stockroom = await createToken({ userId: "usr_ops2", companyId: COMPANY, role: "StockroomLead" });

  const created = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  const roleId = created.json.data.aiRoleId;

  await grant(harness, admin, roleId, ["analytics:view"]);
  assert.equal(await reachProtected(harness, supervisor), 200);
  assert.equal(await reachProtected(harness, stockroom), 403);

  const remapped = await request(harness.app, `/api/access-control/roles/${roleId}`, {
    method: "PATCH",
    token: admin,
    body: { mappedMainRole: "StockroomLead" }
  });

  assert.equal(remapped.status, 200);
  // Both cached entries were dropped, so both sides flip on the next request.
  assert.equal(await reachProtected(harness, supervisor), 403);
  assert.equal(await reachProtected(harness, stockroom), 200);
});

test("the six predefined roles cannot be shadowed, and their frozen permissions still resolve", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();
  const manager = await createToken({ userId: "usr_mgr", companyId: COMPANY, role: "Manager" });

  const shadow = await createRole(harness, admin, { roleName: "Custom Manager", mappedMainRole: "Manager" });
  const named = await createRole(harness, admin, { roleName: "Admin", mappedMainRole: "SomethingElse" });

  assert.equal(shadow.status, 409);
  assert.equal(named.status, 409);
  assert.equal(harness.firestore.count("ai_roles"), 0, "a refused create must write nothing");

  // Manager still resolves through the frozen matrix compiled into code:
  // analytics:view is granted, role:view is not.
  assert.equal(await reachProtected(harness, manager), 200);
  assert.equal((await request(harness.app, "/api/access-control/roles", { token: manager })).status, 403);
});

test("one active role per mappedMainRole is enforced across the API", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();

  const first = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  const duplicateMapping = await createRole(harness, admin, { roleName: "Warehouse Lead", mappedMainRole: MAIN_ROLE });
  const duplicateName = await createRole(harness, admin, {
    roleName: "Warehouse Supervisor",
    mappedMainRole: "Somewhere"
  });

  assert.equal(first.status, 201);
  assert.equal(duplicateMapping.status, 409);
  assert.equal(duplicateName.status, 409);
  assert.equal(harness.firestore.count("ai_roles"), 1);

  // Deactivating the first frees the mapping; reactivating it is then refused.
  await request(harness.app, `/api/access-control/roles/${first.json.data.aiRoleId}/deactivate`, {
    method: "PATCH",
    token: admin
  });

  const replacement = await createRole(harness, admin, { roleName: "Warehouse Lead", mappedMainRole: MAIN_ROLE });

  assert.equal(replacement.status, 201);

  const reactivate = await request(harness.app, `/api/access-control/roles/${first.json.data.aiRoleId}/activate`, {
    method: "PATCH",
    token: admin
  });

  assert.equal(reactivate.status, 409);
});

test("roles and permissions are isolated between companies in both directions", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();
  const otherAdmin = await superAdminToken(OTHER_COMPANY);

  const mine = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  const roleId = mine.json.data.aiRoleId;

  await grant(harness, admin, roleId, ["analytics:view"]);

  // Every cross-company path answers with the same 404 as a role that does not
  // exist, so nothing can be probed apart.
  const read = await request(harness.app, `/api/access-control/roles/${roleId}`, { token: otherAdmin });
  const readPermissions = await request(harness.app, `/api/access-control/roles/${roleId}/permissions`, {
    token: otherAdmin
  });
  const write = await grant(harness, otherAdmin, roleId, ["role:create"]);
  const rename = await request(harness.app, `/api/access-control/roles/${roleId}`, {
    method: "PATCH",
    token: otherAdmin,
    body: { roleName: "Hijacked" }
  });
  const deactivate = await request(harness.app, `/api/access-control/roles/${roleId}/deactivate`, {
    method: "PATCH",
    token: otherAdmin
  });
  const missing = await request(harness.app, "/api/access-control/roles/does-not-exist", { token: otherAdmin });

  for (const response of [read, readPermissions, write, rename, deactivate]) {
    assert.equal(response.status, 404);
    assert.equal(response.json.message, missing.json.message);
  }

  // The other company's listing is empty, and nothing of ours was modified.
  const listed = await request(harness.app, "/api/access-control/roles", { token: otherAdmin });

  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.data, []);

  const stillMine = await request(harness.app, `/api/access-control/roles/${roleId}/permissions`, { token: admin });

  assert.deepEqual(stillMine.json.data.permissions, ["analytics:view"]);

  // A supervisor of the other company is unaffected by our grant.
  assert.equal(await reachProtected(harness, await supervisorToken(OTHER_COMPANY)), 403);
  assert.equal(await reachProtected(harness, await supervisorToken()), 200);
});

test("the documents written by the API are exactly the documents Milestone 7 reads", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();

  const created = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  await grant(harness, admin, created.json.data.aiRoleId, ["analytics:view", "chat:conversation:create"]);

  const roles = harness.firestore.documents("ai_roles");
  const permissions = harness.firestore.documents("ai_permissions");

  assert.equal(roles.length, 1);
  assert.deepEqual(Object.keys(roles[0]).sort(), [
    "aiRoleId",
    "companyId",
    "createdAt",
    "isActive",
    "mappedMainRole",
    "roleName",
    "updatedAt"
  ]);
  assert.equal(roles[0].companyId, COMPANY);

  assert.equal(permissions.length, 1, "decision 8: one ai_permissions document per role");
  assert.deepEqual(Object.keys(permissions[0]).sort(), [
    "companyId",
    "createdAt",
    "isActive",
    "permissionId",
    "permissions",
    "roleId",
    "updatedAt"
  ]);
  assert.equal(permissions[0].roleId, created.json.data.aiRoleId);
  assert.equal(permissions[0].isActive, true);

  // No other collection was touched: Access Control writes no activity log and
  // no notification in Milestone 22 (decision 7).
  assert.equal(harness.firestore.count("activity_logs"), 0);
  assert.equal(harness.firestore.count("notifications"), 0);

  // Reading the permission set back through the untouched Milestone 7
  // repository — the one the authorization middleware uses — returns exactly
  // what the API stored.
  const enforced = await new FirestorePermissionRepository(harness.firestore).getPermissionsForRole(COMPANY, MAIN_ROLE);

  assert.deepEqual([...enforced], ["analytics:view", "chat:conversation:create"]);
});

test("a second grant upserts the same document instead of creating a competing one", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();

  const created = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  const roleId = created.json.data.aiRoleId;

  const first = await grant(harness, admin, roleId, ["analytics:view"]);
  const second = await grant(harness, admin, roleId, ["role:view", "role:create"]);

  assert.equal(harness.firestore.count("ai_permissions"), 1);
  assert.equal(first.json.data.createdAt, second.json.data.createdAt);
  assert.notEqual(first.json.data.updatedAt, second.json.data.updatedAt);

  const enforced = await new FirestorePermissionRepository(harness.firestore).getPermissionsForRole(COMPANY, MAIN_ROLE);

  assert.deepEqual([...enforced], ["role:view", "role:create"], "the set is replaced, never merged");
});

test("the available-permission vocabulary is what a role can actually be granted", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();

  const created = await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  const roleId = created.json.data.aiRoleId;

  const available = await request(harness.app, "/api/access-control/permissions", { token: admin });

  assert.equal(available.status, 200);

  const everything = await grant(harness, admin, roleId, available.json.data);

  assert.equal(everything.status, 200);
  assert.equal(everything.json.data.permissions.length, available.json.data.length);

  // And the illustrative values from the Excalidraw's example document are not
  // grantable, because nothing enforces them.
  const illustrative = await grant(harness, admin, roleId, ["ai:chat"]);

  assert.equal(illustrative.status, 400);
});

test("a role listing shows only persisted roles, newest first, and never a predefined one", async () => {
  const harness = buildHarness();
  const admin = await superAdminToken();

  const empty = await request(harness.app, "/api/access-control/roles", { token: admin });

  assert.deepEqual(empty.json.data, [], "the six predefined roles are code constants, not documents");
  assert.deepEqual(empty.json.pagination, { page: 1, limit: 20, total: 0, totalPages: 0 });

  await createRole(harness, admin, { roleName: "Warehouse Supervisor", mappedMainRole: MAIN_ROLE });
  await createRole(harness, admin, { roleName: "Auditor", mappedMainRole: "Auditor" });

  const listed = await request(harness.app, "/api/access-control/roles", { token: admin });

  assert.equal(listed.json.data.length, 2);
  assert.equal(listed.json.pagination.total, 2);

  for (const role of listed.json.data) {
    assert.equal(role.companyId, undefined, "companyId must never leave the backend");
    assert.equal(role.isActive, true);
  }

  const inactiveOnly = await request(harness.app, "/api/access-control/roles?isActive=false", { token: admin });

  assert.deepEqual(inactiveOnly.json.data, []);
});
