import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreAiRoleRepository } from "../src/infrastructure/firestore/repository/ai-role.repository.js";
import { FirestorePermissionRepository } from "../src/infrastructure/firestore/repository/permission.repository.js";
import type { AiRole } from "../src/modules/ai-roles/domain/entities/ai-role.entity.js";
import { FakeFirestore } from "./helpers/firestore.js";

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

const withRoles = (...roles: AiRole[]): { firestore: FakeFirestore; repository: FirestoreAiRoleRepository } => {
  const firestore = new FakeFirestore();

  for (const role of roles) {
    firestore.seed("ai_roles", role.aiRoleId, { ...role });
  }

  return { firestore, repository: new FirestoreAiRoleRepository(firestore) };
};

test("save writes the frozen field set to the ai_roles collection", async () => {
  const { firestore, repository } = withRoles();

  await repository.save(aRole());

  const documents = firestore.documents("ai_roles");

  assert.equal(documents.length, 1);
  assert.deepEqual(Object.keys(documents[0]).sort(), [
    "aiRoleId",
    "companyId",
    "createdAt",
    "isActive",
    "mappedMainRole",
    "roleName",
    "updatedAt"
  ]);
});

test("save upserts the same document rather than appending", async () => {
  const { firestore, repository } = withRoles(aRole());

  await repository.save(aRole({ roleName: "Warehouse Lead" }));

  assert.equal(firestore.count("ai_roles"), 1);
  assert.equal(firestore.documents("ai_roles")[0].roleName, "Warehouse Lead");
});

test("findById returns null for another company's role and for a missing one", async () => {
  const { repository } = withRoles(aRole());

  assert.notEqual(await repository.findById("company-1", "role-1"), null);
  assert.equal(await repository.findById("company-2", "role-1"), null);
  assert.equal(await repository.findById("company-1", "role-nope"), null);
});

test("findByRoleName is company-scoped in both directions", async () => {
  const { repository } = withRoles(aRole(), aRole({ aiRoleId: "role-2", companyId: "company-2" }));

  const own = await repository.findByRoleName("company-1", "Warehouse Supervisor");
  const other = await repository.findByRoleName("company-2", "Warehouse Supervisor");

  assert.equal(own?.aiRoleId, "role-1");
  assert.equal(other?.aiRoleId, "role-2");
  assert.equal(await repository.findByRoleName("company-3", "Warehouse Supervisor"), null);
});

test("findActiveByMappedMainRole ignores inactive roles", async () => {
  const { repository } = withRoles(aRole({ isActive: false }));

  assert.equal(await repository.findActiveByMappedMainRole("company-1", "WarehouseSupervisor"), null);
});

test("findActiveByMappedMainRole finds the active role and never another company's", async () => {
  const { repository } = withRoles(
    aRole({ aiRoleId: "role-1", isActive: false }),
    aRole({ aiRoleId: "role-2", roleName: "Warehouse Lead" }),
    aRole({ aiRoleId: "role-3", companyId: "company-2" })
  );

  const found = await repository.findActiveByMappedMainRole("company-1", "WarehouseSupervisor");

  assert.equal(found?.aiRoleId, "role-2");
});

test("listByCompany returns only the caller's roles, newest first", async () => {
  const { repository } = withRoles(
    aRole({ aiRoleId: "role-1", createdAt: "2026-08-01T00:00:00.000Z" }),
    aRole({ aiRoleId: "role-2", roleName: "Auditor", createdAt: "2026-08-03T00:00:00.000Z" }),
    aRole({ aiRoleId: "role-3", roleName: "Clerk", createdAt: "2026-08-02T00:00:00.000Z" }),
    aRole({ aiRoleId: "role-9", companyId: "company-2" })
  );

  const result = await repository.listByCompany("company-1", { page: 1, limit: 20 });

  assert.deepEqual(
    result.items.map((role) => role.aiRoleId),
    ["role-2", "role-3", "role-1"]
  );
  assert.equal(result.total, 3);
});

test("listByCompany breaks createdAt ties deterministically by aiRoleId", async () => {
  const { repository } = withRoles(
    aRole({ aiRoleId: "role-a", roleName: "A" }),
    aRole({ aiRoleId: "role-c", roleName: "C" }),
    aRole({ aiRoleId: "role-b", roleName: "B" })
  );

  const result = await repository.listByCompany("company-1", { page: 1, limit: 20 });

  assert.deepEqual(
    result.items.map((role) => role.aiRoleId),
    ["role-c", "role-b", "role-a"]
  );
});

test("listByCompany paginates without repeating or skipping a role", async () => {
  const { repository } = withRoles(
    aRole({ aiRoleId: "role-1", createdAt: "2026-08-01T00:00:00.000Z" }),
    aRole({ aiRoleId: "role-2", roleName: "B", createdAt: "2026-08-02T00:00:00.000Z" }),
    aRole({ aiRoleId: "role-3", roleName: "C", createdAt: "2026-08-03T00:00:00.000Z" })
  );

  const first = await repository.listByCompany("company-1", { page: 1, limit: 2 });
  const second = await repository.listByCompany("company-1", { page: 2, limit: 2 });

  assert.deepEqual(
    [...first.items, ...second.items].map((role) => role.aiRoleId),
    ["role-3", "role-2", "role-1"]
  );
  assert.equal(first.total, 3);
  assert.equal(second.total, 3);
});

test("listByCompany applies the isActive filter", async () => {
  const { repository } = withRoles(aRole(), aRole({ aiRoleId: "role-2", roleName: "Auditor", isActive: false }));

  const active = await repository.listByCompany("company-1", { page: 1, limit: 20, isActive: true });
  const inactive = await repository.listByCompany("company-1", { page: 1, limit: 20, isActive: false });

  assert.deepEqual(
    active.items.map((role) => role.aiRoleId),
    ["role-1"]
  );
  assert.deepEqual(
    inactive.items.map((role) => role.aiRoleId),
    ["role-2"]
  );
});

test("a role written here is readable by Milestone 7's enforcement repository", async () => {
  // Decision 3 keeps the collection paths Milestone 7 already queries. This is
  // the executable form of that promise: the management repository writes, and
  // the untouched enforcement repository reads, over one shared Firestore.
  const firestore = new FakeFirestore();
  const roles = new FirestoreAiRoleRepository(firestore);

  await roles.save(aRole());
  firestore.seed("ai_permissions", "perm-1", {
    permissionId: "perm-1",
    roleId: "role-1",
    companyId: "company-1",
    permissions: ["analytics:view"],
    isActive: true,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z"
  });

  const permissions = await new FirestorePermissionRepository(firestore).getPermissionsForRole(
    "company-1",
    "WarehouseSupervisor"
  );

  assert.deepEqual([...permissions], ["analytics:view"]);
});
