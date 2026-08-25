import assert from "node:assert/strict";
import test from "node:test";

import { AVAILABLE_PERMISSIONS } from "../src/modules/ai-permissions/domain/constants/available-permissions.js";
import type { AiPermission } from "../src/modules/ai-permissions/domain/entities/ai-permission.entity.js";
import type { AiRoleLookup, LookedUpAiRole } from "../src/modules/ai-permissions/domain/ports/ai-role-lookup.js";
import type { PermissionCacheInvalidator } from "../src/modules/ai-permissions/domain/ports/permission-cache-invalidator.js";
import type { AiPermissionRepository } from "../src/modules/ai-permissions/domain/repository/ai-permission.repository.js";
import { GetRolePermissionsUseCase } from "../src/modules/ai-permissions/usecase/get-role-permissions.usecase.js";
import { ListAvailablePermissionsUseCase } from "../src/modules/ai-permissions/usecase/list-available-permissions.usecase.js";
import { UpdateRolePermissionsUseCase } from "../src/modules/ai-permissions/usecase/update-role-permissions.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { ERROR_CODES } from "../src/shared/errors/error-codes.js";

const ROLE: LookedUpAiRole = { aiRoleId: "role-1", companyId: "company-1", mappedMainRole: "WarehouseSupervisor" };

/** Mirrors GetAiRoleUseCase: throws a 404 rather than returning null. */
class FakeAiRoleLookup implements AiRoleLookup {
  public readonly calls: Array<{ companyId: string; aiRoleId: string }> = [];

  public constructor(private readonly roles: LookedUpAiRole[] = [ROLE]) {}

  public async execute(companyId: string, aiRoleId: string): Promise<LookedUpAiRole> {
    this.calls.push({ companyId, aiRoleId });

    const role = this.roles.find((candidate) => candidate.aiRoleId === aiRoleId && candidate.companyId === companyId);

    if (!role) {
      throw new AppError("AI role not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return role;
  }
}

class FakeAiPermissionRepository implements AiPermissionRepository {
  public readonly saved: AiPermission[] = [];

  public constructor(private readonly documents: AiPermission[] = []) {}

  public async findByRole(companyId: string, roleId: string): Promise<AiPermission | null> {
    return this.documents.find((doc) => doc.companyId === companyId && doc.roleId === roleId) ?? null;
  }

  public async save(permission: AiPermission): Promise<void> {
    this.saved.push(permission);

    const index = this.documents.findIndex((doc) => doc.permissionId === permission.permissionId);

    if (index === -1) {
      this.documents.push(permission);
    } else {
      this.documents[index] = permission;
    }
  }
}

class RecordingInvalidator implements PermissionCacheInvalidator {
  public readonly invalidated: Array<{ companyId: string; mappedMainRole: string }> = [];

  public async invalidate(companyId: string, mappedMainRole: string): Promise<void> {
    this.invalidated.push({ companyId, mappedMainRole });
  }
}

const aPermissionDocument = (overrides: Partial<AiPermission> = {}): AiPermission => ({
  permissionId: "perm-1",
  roleId: "role-1",
  companyId: "company-1",
  permissions: ["chat:conversation:create"],
  isActive: true,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

const failure = async (run: () => Promise<unknown>): Promise<AppError> => {
  try {
    await run();
  } catch (error) {
    assert.ok(error instanceof AppError, "expected an AppError");
    return error;
  }

  throw new Error("expected the use case to throw");
};

/* ------------------------------------------------ list available permissions */

test("list available - returns the frozen vocabulary", async () => {
  const permissions = await new ListAvailablePermissionsUseCase().execute();

  assert.deepEqual([...permissions], [...AVAILABLE_PERMISSIONS]);
});

/* --------------------------------------------------- get role permissions */

test("get - returns the role's stored permissions", async () => {
  const useCase = new GetRolePermissionsUseCase(
    new FakeAiRoleLookup(),
    new FakeAiPermissionRepository([aPermissionDocument({ permissions: ["analytics:view", "integration:view"] })])
  );

  const result = await useCase.execute("company-1", "role-1");

  assert.deepEqual(result, {
    roleId: "role-1",
    permissions: ["analytics:view", "integration:view"],
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z"
  });
});

test("get - a role with no permission document reads as an empty list, not a 404", async () => {
  const useCase = new GetRolePermissionsUseCase(new FakeAiRoleLookup(), new FakeAiPermissionRepository());

  const result = await useCase.execute("company-1", "role-1");

  assert.deepEqual(result, { roleId: "role-1", permissions: [], createdAt: null, updatedAt: null });
});

test("get - a missing role and another company's role produce the same 404", async () => {
  const useCase = new GetRolePermissionsUseCase(new FakeAiRoleLookup(), new FakeAiPermissionRepository());

  const missing = await failure(() => useCase.execute("company-1", "role-nope"));
  const otherCompany = await failure(() => useCase.execute("company-2", "role-1"));

  assert.equal(missing.statusCode, 404);
  assert.equal(otherCompany.statusCode, 404);
  assert.equal(missing.message, otherCompany.message);
});

test("get - the role is always resolved with the caller's own companyId", async () => {
  const lookup = new FakeAiRoleLookup();

  await new GetRolePermissionsUseCase(lookup, new FakeAiPermissionRepository()).execute("company-1", "role-1");

  assert.deepEqual(lookup.calls, [{ companyId: "company-1", aiRoleId: "role-1" }]);
});

/* ------------------------------------------------ update role permissions */

test("update - creates the role's first permission document and invalidates its main role", async () => {
  const repository = new FakeAiPermissionRepository();
  const invalidator = new RecordingInvalidator();

  const saved = await new UpdateRolePermissionsUseCase(new FakeAiRoleLookup(), repository, invalidator).execute({
    companyId: "company-1",
    roleId: "role-1",
    permissions: ["analytics:view", "chat:conversation:create"]
  });

  assert.deepEqual(Object.keys(saved).sort(), [
    "companyId",
    "createdAt",
    "isActive",
    "permissionId",
    "permissions",
    "roleId",
    "updatedAt"
  ]);
  assert.deepEqual(saved.permissions, ["analytics:view", "chat:conversation:create"]);
  assert.equal(saved.roleId, "role-1");
  assert.equal(saved.companyId, "company-1");
  // Milestone 7 only reads a permission document when isActive is true.
  assert.equal(saved.isActive, true);
  assert.equal(saved.createdAt, saved.updatedAt);
  assert.deepEqual(repository.saved, [saved]);
  assert.deepEqual(invalidator.invalidated, [{ companyId: "company-1", mappedMainRole: "WarehouseSupervisor" }]);
});

test("update - upserts the same document rather than creating a second one (decision 8)", async () => {
  const existing = aPermissionDocument();
  const repository = new FakeAiPermissionRepository([existing]);

  const saved = await new UpdateRolePermissionsUseCase(
    new FakeAiRoleLookup(),
    repository,
    new RecordingInvalidator()
  ).execute({ companyId: "company-1", roleId: "role-1", permissions: ["role:view"] });

  assert.equal(saved.permissionId, "perm-1");
  assert.equal(saved.createdAt, "2026-08-01T00:00:00.000Z");
  assert.notEqual(saved.updatedAt, "2026-08-01T00:00:00.000Z");
  assert.deepEqual(saved.permissions, ["role:view"]);
  assert.equal(repository.saved.length, 1);
});

test("update - replaces the whole set rather than merging with what was stored", async () => {
  const repository = new FakeAiPermissionRepository([
    aPermissionDocument({ permissions: ["analytics:view", "integration:view", "role:view"] })
  ]);

  const saved = await new UpdateRolePermissionsUseCase(
    new FakeAiRoleLookup(),
    repository,
    new RecordingInvalidator()
  ).execute({ companyId: "company-1", roleId: "role-1", permissions: ["analytics:view"] });

  assert.deepEqual(saved.permissions, ["analytics:view"]);
});

test("update - an empty array is a valid full revocation", async () => {
  const repository = new FakeAiPermissionRepository([aPermissionDocument()]);

  const saved = await new UpdateRolePermissionsUseCase(
    new FakeAiRoleLookup(),
    repository,
    new RecordingInvalidator()
  ).execute({ companyId: "company-1", roleId: "role-1", permissions: [] });

  assert.deepEqual(saved.permissions, []);
  assert.equal(saved.isActive, true, "the document must stay readable so it overrides nothing back on");
});

test("update - duplicates are collapsed while the caller's order is preserved", async () => {
  const repository = new FakeAiPermissionRepository();

  const saved = await new UpdateRolePermissionsUseCase(
    new FakeAiRoleLookup(),
    repository,
    new RecordingInvalidator()
  ).execute({
    companyId: "company-1",
    roleId: "role-1",
    permissions: ["role:view", "analytics:view", "role:view", "analytics:view"]
  });

  assert.deepEqual(saved.permissions, ["role:view", "analytics:view"]);
});

test("update - an unknown permission is a 400 naming the field, and nothing is written", async () => {
  const repository = new FakeAiPermissionRepository();
  const invalidator = new RecordingInvalidator();

  const error = await failure(() =>
    new UpdateRolePermissionsUseCase(new FakeAiRoleLookup(), repository, invalidator).execute({
      companyId: "company-1",
      roleId: "role-1",
      // The Excalidraw's illustrative example values, which nothing enforces.
      permissions: ["analytics:view", "ai:chat"]
    })
  );

  assert.equal(error.statusCode, 400);
  assert.equal(error.code, "VALIDATION_ERROR");
  assert.match(error.fields?.permissions ?? "", /ai:chat/);
  assert.deepEqual(repository.saved, []);
  assert.deepEqual(invalidator.invalidated, []);
});

test("update - every permission in the frozen vocabulary can be granted at once", async () => {
  const repository = new FakeAiPermissionRepository();

  const saved = await new UpdateRolePermissionsUseCase(
    new FakeAiRoleLookup(),
    repository,
    new RecordingInvalidator()
  ).execute({ companyId: "company-1", roleId: "role-1", permissions: [...AVAILABLE_PERMISSIONS] });

  assert.equal(saved.permissions.length, AVAILABLE_PERMISSIONS.length);
});

test("update - another company's role is a 404, before any write or invalidation", async () => {
  const repository = new FakeAiPermissionRepository([aPermissionDocument()]);
  const invalidator = new RecordingInvalidator();

  const error = await failure(() =>
    new UpdateRolePermissionsUseCase(new FakeAiRoleLookup(), repository, invalidator).execute({
      companyId: "company-2",
      roleId: "role-1",
      permissions: ["role:create"]
    })
  );

  assert.equal(error.statusCode, 404);
  assert.deepEqual(repository.saved, []);
  assert.deepEqual(invalidator.invalidated, []);
});

test("update - the stored document always carries the caller's companyId", async () => {
  const repository = new FakeAiPermissionRepository();

  const saved = await new UpdateRolePermissionsUseCase(
    new FakeAiRoleLookup([ROLE, { aiRoleId: "role-9", companyId: "company-9", mappedMainRole: "Other" }]),
    repository,
    new RecordingInvalidator()
  ).execute({ companyId: "company-9", roleId: "role-9", permissions: ["analytics:view"] });

  assert.equal(saved.companyId, "company-9");
});
