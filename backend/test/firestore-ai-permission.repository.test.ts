import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreAiPermissionRepository } from "../src/infrastructure/firestore/repository/ai-permission.repository.js";
import type { AiPermission } from "../src/modules/ai-permissions/domain/entities/ai-permission.entity.js";
import { FakeFirestore } from "./helpers/firestore.js";

const aPermission = (overrides: Partial<AiPermission> = {}): AiPermission => ({
  permissionId: "perm-1",
  roleId: "role-1",
  companyId: "company-1",
  permissions: ["analytics:view"],
  isActive: true,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

const withDocuments = (
  ...documents: AiPermission[]
): { firestore: FakeFirestore; repository: FirestoreAiPermissionRepository } => {
  const firestore = new FakeFirestore();

  for (const document of documents) {
    firestore.seed("ai_permissions", document.permissionId, { ...document });
  }

  return { firestore, repository: new FirestoreAiPermissionRepository(firestore) };
};

test("save writes the frozen field set to the ai_permissions collection", async () => {
  const { firestore, repository } = withDocuments();

  await repository.save(aPermission());

  const documents = firestore.documents("ai_permissions");

  assert.equal(documents.length, 1);
  assert.deepEqual(Object.keys(documents[0]).sort(), [
    "companyId",
    "createdAt",
    "isActive",
    "permissionId",
    "permissions",
    "roleId",
    "updatedAt"
  ]);
  assert.deepEqual(documents[0].permissions, ["analytics:view"]);
});

test("save upserts the role's single document rather than creating a second one", async () => {
  const { firestore, repository } = withDocuments(aPermission());

  await repository.save(aPermission({ permissions: ["role:view", "role:create"] }));

  assert.equal(firestore.count("ai_permissions"), 1);
  assert.deepEqual(firestore.documents("ai_permissions")[0].permissions, ["role:view", "role:create"]);
});

test("findByRole resolves by companyId + roleId, not by document id", async () => {
  const { repository } = withDocuments(aPermission({ permissionId: "perm-xyz" }));

  const found = await repository.findByRole("company-1", "role-1");

  assert.equal(found?.permissionId, "perm-xyz");
  assert.deepEqual(found?.permissions, ["analytics:view"]);
});

test("findByRole returns null for a role with no document", async () => {
  const { repository } = withDocuments();

  assert.equal(await repository.findByRole("company-1", "role-1"), null);
});

test("findByRole is company-scoped in both directions", async () => {
  const { repository } = withDocuments(
    aPermission({ permissionId: "perm-1", companyId: "company-1", permissions: ["analytics:view"] }),
    aPermission({ permissionId: "perm-2", companyId: "company-2", permissions: ["role:create"] })
  );

  const first = await repository.findByRole("company-1", "role-1");
  const second = await repository.findByRole("company-2", "role-1");

  assert.deepEqual(first?.permissions, ["analytics:view"]);
  assert.deepEqual(second?.permissions, ["role:create"]);
  // A company that owns no document for that role sees nothing, even though
  // documents with the same roleId exist for other tenants.
  assert.equal(await repository.findByRole("company-3", "role-1"), null);
});

test("an empty permission array round-trips as an empty array, not as a missing document", async () => {
  const { repository } = withDocuments();

  await repository.save(aPermission({ permissions: [] }));

  const found = await repository.findByRole("company-1", "role-1");

  assert.notEqual(found, null);
  assert.deepEqual(found?.permissions, []);
});
