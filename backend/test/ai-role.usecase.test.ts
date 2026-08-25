import assert from "node:assert/strict";
import test from "node:test";

import type { PermissionCacheInvalidator } from "../src/modules/ai-permissions/domain/ports/permission-cache-invalidator.js";
import type { AiRole } from "../src/modules/ai-roles/domain/entities/ai-role.entity.js";
import type {
  AiRoleRepository,
  ListAiRolesFilter,
  ListAiRolesResult
} from "../src/modules/ai-roles/domain/repository/ai-role.repository.js";
import { ActivateAiRoleUseCase } from "../src/modules/ai-roles/usecase/activate-ai-role.usecase.js";
import { CreateAiRoleUseCase } from "../src/modules/ai-roles/usecase/create-ai-role.usecase.js";
import { DeactivateAiRoleUseCase } from "../src/modules/ai-roles/usecase/deactivate-ai-role.usecase.js";
import { GetAiRoleUseCase } from "../src/modules/ai-roles/usecase/get-ai-role.usecase.js";
import { ListAiRolesUseCase } from "../src/modules/ai-roles/usecase/list-ai-roles.usecase.js";
import { UpdateAiRoleUseCase } from "../src/modules/ai-roles/usecase/update-ai-role.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";

const aRole = (overrides: Partial<AiRole> = {}): AiRole => ({
  aiRoleId: "role-1",
  companyId: "company-1",
  roleName: "Warehouse Supervisor",
  mappedMainRole: "WarehouseSupervisor",
  isActive: true,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

/** In-memory AiRoleRepository enforcing the same company scoping as Firestore. */
class FakeAiRoleRepository implements AiRoleRepository {
  public readonly saved: AiRole[] = [];

  public constructor(private readonly roles: AiRole[] = []) {}

  public async save(role: AiRole): Promise<void> {
    this.saved.push(role);

    const index = this.roles.findIndex((existing) => existing.aiRoleId === role.aiRoleId);

    if (index === -1) {
      this.roles.push(role);
    } else {
      this.roles[index] = role;
    }
  }

  public async findById(companyId: string, aiRoleId: string): Promise<AiRole | null> {
    return this.roles.find((role) => role.aiRoleId === aiRoleId && role.companyId === companyId) ?? null;
  }

  public async findByRoleName(companyId: string, roleName: string): Promise<AiRole | null> {
    return this.roles.find((role) => role.companyId === companyId && role.roleName === roleName) ?? null;
  }

  public async findActiveByMappedMainRole(companyId: string, mappedMainRole: string): Promise<AiRole | null> {
    return (
      this.roles.find(
        (role) => role.companyId === companyId && role.mappedMainRole === mappedMainRole && role.isActive
      ) ?? null
    );
  }

  public async listByCompany(companyId: string, filter: ListAiRolesFilter): Promise<ListAiRolesResult> {
    const owned = this.roles.filter((role) => role.companyId === companyId);
    const matching = filter.isActive === undefined ? owned : owned.filter((role) => role.isActive === filter.isActive);
    const start = (filter.page - 1) * filter.limit;

    return { items: matching.slice(start, start + filter.limit), total: matching.length };
  }
}

class RecordingInvalidator implements PermissionCacheInvalidator {
  public readonly invalidated: Array<{ companyId: string; mappedMainRole: string }> = [];

  public async invalidate(companyId: string, mappedMainRole: string): Promise<void> {
    this.invalidated.push({ companyId, mappedMainRole });
  }
}

const failure = async (run: () => Promise<unknown>): Promise<AppError> => {
  try {
    await run();
  } catch (error) {
    assert.ok(error instanceof AppError, "expected an AppError");
    return error;
  }

  throw new Error("expected the use case to throw");
};

/* --------------------------------------------------------------- create */

test("create - persists an active role with the frozen field set and invalidates its mapping", async () => {
  const repository = new FakeAiRoleRepository();
  const invalidator = new RecordingInvalidator();

  const role = await new CreateAiRoleUseCase(repository, invalidator).execute({
    companyId: "company-1",
    roleName: "Warehouse Supervisor",
    mappedMainRole: "WarehouseSupervisor"
  });

  assert.deepEqual(Object.keys(role).sort(), [
    "aiRoleId",
    "companyId",
    "createdAt",
    "isActive",
    "mappedMainRole",
    "roleName",
    "updatedAt"
  ]);
  assert.equal(role.companyId, "company-1");
  assert.equal(role.isActive, true);
  assert.equal(role.createdAt, role.updatedAt);
  assert.ok(role.aiRoleId.length > 0);
  assert.deepEqual(repository.saved, [role]);
  assert.deepEqual(invalidator.invalidated, [{ companyId: "company-1", mappedMainRole: "WarehouseSupervisor" }]);
});

test("create - rejects each of the six predefined role names as roleName", async () => {
  for (const reserved of ["Super Admin", "Admin", "Manager", "Employee", "Intern", "User"]) {
    const repository = new FakeAiRoleRepository();
    const error = await failure(() =>
      new CreateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
        companyId: "company-1",
        roleName: reserved,
        mappedMainRole: "Custom"
      })
    );

    assert.equal(error.statusCode, 409);
    assert.equal(error.code, "CONFLICT");
    assert.deepEqual(repository.saved, [], "nothing may be persisted for a reserved name");
  }
});

test("create - rejects a mappedMainRole that would shadow a predefined role's frozen permissions", async () => {
  const repository = new FakeAiRoleRepository();

  const error = await failure(() =>
    new CreateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
      companyId: "company-1",
      roleName: "Custom Admin",
      mappedMainRole: "Admin"
    })
  );

  assert.equal(error.statusCode, 409);
  assert.match(error.message, /cannot be overridden/);
  assert.deepEqual(repository.saved, []);
});

test("create - a lookalike main role that Milestone 7 would not match is allowed", async () => {
  const repository = new FakeAiRoleRepository();

  const role = await new CreateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
    companyId: "company-1",
    roleName: "Junior Admin",
    mappedMainRole: "admin"
  });

  assert.equal(role.mappedMainRole, "admin");
});

test("create - a duplicate roleName in the same company is a 409", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);

  const error = await failure(() =>
    new CreateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
      companyId: "company-1",
      roleName: "Warehouse Supervisor",
      mappedMainRole: "SomethingElse"
    })
  );

  assert.equal(error.statusCode, 409);
  assert.deepEqual(repository.saved, []);
});

test("create - the same roleName in another company is allowed", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);

  const role = await new CreateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
    companyId: "company-2",
    roleName: "Warehouse Supervisor",
    mappedMainRole: "WarehouseSupervisor"
  });

  assert.equal(role.companyId, "company-2");
});

test("create - a second active role for the same mappedMainRole is a 409 (decision 6)", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);

  const error = await failure(() =>
    new CreateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
      companyId: "company-1",
      roleName: "Warehouse Lead",
      mappedMainRole: "WarehouseSupervisor"
    })
  );

  assert.equal(error.statusCode, 409);
  assert.match(error.message, /already mapped/);
});

test("create - reusing the mapping of an *inactive* role is allowed", async () => {
  const repository = new FakeAiRoleRepository([aRole({ isActive: false })]);

  const role = await new CreateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
    companyId: "company-1",
    roleName: "Warehouse Lead",
    mappedMainRole: "WarehouseSupervisor"
  });

  assert.equal(role.roleName, "Warehouse Lead");
});

/* ------------------------------------------------------------ get / list */

test("get - returns the role", async () => {
  const role = await new GetAiRoleUseCase(new FakeAiRoleRepository([aRole()])).execute("company-1", "role-1");

  assert.equal(role.aiRoleId, "role-1");
});

test("get - a missing role and another company's role produce the same 404", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);
  const useCase = new GetAiRoleUseCase(repository);

  const missing = await failure(() => useCase.execute("company-1", "role-nope"));
  const otherCompany = await failure(() => useCase.execute("company-2", "role-1"));

  assert.equal(missing.statusCode, 404);
  assert.equal(otherCompany.statusCode, 404);
  assert.equal(missing.message, otherCompany.message);
  assert.equal(missing.code, otherCompany.code);
});

test("list - paginates and reports totalPages", async () => {
  const roles = [aRole({ aiRoleId: "role-1" }), aRole({ aiRoleId: "role-2", roleName: "Auditor" })];

  const result = await new ListAiRolesUseCase(new FakeAiRoleRepository(roles)).execute({
    companyId: "company-1",
    page: 1,
    limit: 1
  });

  assert.equal(result.items.length, 1);
  assert.equal(result.total, 2);
  assert.equal(result.totalPages, 2);
  assert.equal(result.page, 1);
  assert.equal(result.limit, 1);
});

test("list - the isActive filter is passed through", async () => {
  const roles = [aRole({ aiRoleId: "role-1" }), aRole({ aiRoleId: "role-2", roleName: "Auditor", isActive: false })];
  const useCase = new ListAiRolesUseCase(new FakeAiRoleRepository(roles));

  const active = await useCase.execute({ companyId: "company-1", page: 1, limit: 20, isActive: true });
  const inactive = await useCase.execute({ companyId: "company-1", page: 1, limit: 20, isActive: false });

  assert.deepEqual(
    active.items.map((role) => role.aiRoleId),
    ["role-1"]
  );
  assert.deepEqual(
    inactive.items.map((role) => role.aiRoleId),
    ["role-2"]
  );
});

test("list - never returns another company's roles", async () => {
  const roles = [aRole(), aRole({ aiRoleId: "role-2", companyId: "company-2" })];

  const result = await new ListAiRolesUseCase(new FakeAiRoleRepository(roles)).execute({
    companyId: "company-1",
    page: 1,
    limit: 20
  });

  assert.deepEqual(
    result.items.map((role) => role.aiRoleId),
    ["role-1"]
  );
});

/* --------------------------------------------------------------- update */

test("update - merges the provided fields and moves updatedAt only", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);
  const invalidator = new RecordingInvalidator();

  const updated = await new UpdateAiRoleUseCase(repository, invalidator).execute({
    companyId: "company-1",
    aiRoleId: "role-1",
    roleName: "Warehouse Lead"
  });

  assert.equal(updated.roleName, "Warehouse Lead");
  assert.equal(updated.mappedMainRole, "WarehouseSupervisor");
  assert.equal(updated.createdAt, "2026-08-01T00:00:00.000Z");
  assert.notEqual(updated.updatedAt, "2026-08-01T00:00:00.000Z");
  assert.equal(updated.isActive, true);
  assert.deepEqual(invalidator.invalidated, [{ companyId: "company-1", mappedMainRole: "WarehouseSupervisor" }]);
});

test("update - a remapping invalidates both the old and the new main role", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);
  const invalidator = new RecordingInvalidator();

  await new UpdateAiRoleUseCase(repository, invalidator).execute({
    companyId: "company-1",
    aiRoleId: "role-1",
    mappedMainRole: "StockroomLead"
  });

  assert.deepEqual(invalidator.invalidated, [
    { companyId: "company-1", mappedMainRole: "WarehouseSupervisor" },
    { companyId: "company-1", mappedMainRole: "StockroomLead" }
  ]);
});

test("update - another company's role is a 404 and writes nothing", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);

  const error = await failure(() =>
    new UpdateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
      companyId: "company-2",
      aiRoleId: "role-1",
      roleName: "Hijacked"
    })
  );

  assert.equal(error.statusCode, 404);
  assert.deepEqual(repository.saved, []);
});

test("update - cannot rename to a predefined role name or remap onto one", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);
  const useCase = new UpdateAiRoleUseCase(repository, new RecordingInvalidator());

  const renamed = await failure(() =>
    useCase.execute({ companyId: "company-1", aiRoleId: "role-1", roleName: "Manager" })
  );
  const remapped = await failure(() =>
    useCase.execute({ companyId: "company-1", aiRoleId: "role-1", mappedMainRole: "Manager" })
  );

  assert.equal(renamed.statusCode, 409);
  assert.equal(remapped.statusCode, 409);
  assert.deepEqual(repository.saved, []);
});

test("update - renaming onto another role's name is a 409, keeping its own name is not", async () => {
  const repository = new FakeAiRoleRepository([aRole(), aRole({ aiRoleId: "role-2", roleName: "Auditor", mappedMainRole: "Auditor" })]);
  const useCase = new UpdateAiRoleUseCase(repository, new RecordingInvalidator());

  const conflict = await failure(() =>
    useCase.execute({ companyId: "company-1", aiRoleId: "role-1", roleName: "Auditor" })
  );

  assert.equal(conflict.statusCode, 409);

  const unchanged = await useCase.execute({
    companyId: "company-1",
    aiRoleId: "role-1",
    roleName: "Warehouse Supervisor"
  });

  assert.equal(unchanged.roleName, "Warehouse Supervisor");
});

test("update - remapping an active role onto another active role's mapping is a 409", async () => {
  const repository = new FakeAiRoleRepository([
    aRole(),
    aRole({ aiRoleId: "role-2", roleName: "Auditor", mappedMainRole: "Auditor" })
  ]);

  const error = await failure(() =>
    new UpdateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
      companyId: "company-1",
      aiRoleId: "role-1",
      mappedMainRole: "Auditor"
    })
  );

  assert.equal(error.statusCode, 409);
  assert.deepEqual(repository.saved, []);
});

test("update - remapping an inactive role onto a taken mapping is allowed", async () => {
  // Decision 6 constrains *active* roles: an inactive role is invisible to
  // Milestone 7's lookup, so it cannot make the resolution ambiguous. Its
  // activation is where the rule is enforced instead.
  const repository = new FakeAiRoleRepository([
    aRole({ isActive: false }),
    aRole({ aiRoleId: "role-2", roleName: "Auditor", mappedMainRole: "Auditor" })
  ]);

  const updated = await new UpdateAiRoleUseCase(repository, new RecordingInvalidator()).execute({
    companyId: "company-1",
    aiRoleId: "role-1",
    mappedMainRole: "Auditor"
  });

  assert.equal(updated.mappedMainRole, "Auditor");
  assert.equal(updated.isActive, false);
});

/* ------------------------------------------------ activate / deactivate */

test("deactivate - flips isActive and invalidates the cached mapping", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);
  const invalidator = new RecordingInvalidator();

  const updated = await new DeactivateAiRoleUseCase(repository, invalidator).execute("company-1", "role-1");

  assert.equal(updated.isActive, false);
  assert.notEqual(updated.updatedAt, "2026-08-01T00:00:00.000Z");
  assert.deepEqual(invalidator.invalidated, [{ companyId: "company-1", mappedMainRole: "WarehouseSupervisor" }]);
});

test("activate - restores an inactive role and invalidates the cached mapping", async () => {
  const repository = new FakeAiRoleRepository([aRole({ isActive: false })]);
  const invalidator = new RecordingInvalidator();

  const updated = await new ActivateAiRoleUseCase(repository, invalidator).execute("company-1", "role-1");

  assert.equal(updated.isActive, true);
  assert.deepEqual(invalidator.invalidated, [{ companyId: "company-1", mappedMainRole: "WarehouseSupervisor" }]);
});

test("activate - re-activating an already active role is idempotent, not a self-conflict", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);

  const updated = await new ActivateAiRoleUseCase(repository, new RecordingInvalidator()).execute("company-1", "role-1");

  assert.equal(updated.isActive, true);
});

test("activate - refuses when another active role already holds the mapping", async () => {
  const repository = new FakeAiRoleRepository([
    aRole({ aiRoleId: "role-1", roleName: "Old Supervisor", isActive: false }),
    aRole({ aiRoleId: "role-2", roleName: "New Supervisor" })
  ]);

  const error = await failure(() =>
    new ActivateAiRoleUseCase(repository, new RecordingInvalidator()).execute("company-1", "role-1")
  );

  assert.equal(error.statusCode, 409);
  assert.deepEqual(repository.saved, []);
});

test("activate / deactivate - another company's role is a 404 and writes nothing", async () => {
  const repository = new FakeAiRoleRepository([aRole()]);
  const invalidator = new RecordingInvalidator();

  const activate = await failure(() =>
    new ActivateAiRoleUseCase(repository, invalidator).execute("company-2", "role-1")
  );
  const deactivate = await failure(() =>
    new DeactivateAiRoleUseCase(repository, invalidator).execute("company-2", "role-1")
  );

  assert.equal(activate.statusCode, 404);
  assert.equal(deactivate.statusCode, 404);
  assert.deepEqual(repository.saved, []);
  assert.deepEqual(invalidator.invalidated, []);
});
