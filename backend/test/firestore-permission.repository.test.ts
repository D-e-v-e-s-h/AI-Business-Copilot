import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_PERMISSION_MATRIX } from "../src/modules/ai-permissions/domain/constants/default-permission-matrix.js";
import {
  FirestorePermissionRepository,
  type PermissionFirestoreClient,
  type PermissionFirestoreQuery,
  type PermissionFirestoreSnapshot
} from "../src/infrastructure/firestore/repository/permission.repository.js";

const emptySnapshot: PermissionFirestoreSnapshot = { empty: true, docs: [] };

const snapshotFor = (fields: Record<string, unknown>): PermissionFirestoreSnapshot => ({
  empty: false,
  docs: [{ get: (field: string) => fields[field] }]
});

const fakeFirestoreClient = (collections: Record<string, PermissionFirestoreSnapshot>): PermissionFirestoreClient => ({
  collection: (name: string): PermissionFirestoreQuery => {
    const query: PermissionFirestoreQuery = {
      where: () => query,
      limit: () => query,
      get: async () => collections[name] ?? emptySnapshot
    };

    return query;
  }
});

test("falls back to the frozen default matrix when a default role has no Firestore document", async () => {
  const client = fakeFirestoreClient({ ai_roles: emptySnapshot });
  const repository = new FirestorePermissionRepository(client);

  const permissions = await repository.getPermissionsForRole("company-1", "Manager");

  assert.deepEqual(permissions, DEFAULT_PERMISSION_MATRIX.Manager);
});

test("returns an empty permission list when a non-default (custom) role has no Firestore document", async () => {
  const client = fakeFirestoreClient({ ai_roles: emptySnapshot });
  const repository = new FirestorePermissionRepository(client);

  const permissions = await repository.getPermissionsForRole("company-1", "Custom Analyst");

  assert.deepEqual(permissions, []);
});

test("returns the permissions from Firestore when a matching role and permission document exist", async () => {
  const client = fakeFirestoreClient({
    ai_roles: snapshotFor({ aiRoleId: "role_001" }),
    ai_permissions: snapshotFor({ permissions: ["ai:chat", "ai:analytics:view"] })
  });
  const repository = new FirestorePermissionRepository(client);

  const permissions = await repository.getPermissionsForRole("company-1", "Manager");

  assert.deepEqual(permissions, ["ai:chat", "ai:analytics:view"]);
});

test("falls back to the default matrix when the role exists but has no active permission document", async () => {
  const client = fakeFirestoreClient({
    ai_roles: snapshotFor({ aiRoleId: "role_001" }),
    ai_permissions: emptySnapshot
  });
  const repository = new FirestorePermissionRepository(client);

  const permissions = await repository.getPermissionsForRole("company-1", "Admin");

  assert.deepEqual(permissions, DEFAULT_PERMISSION_MATRIX.Admin);
});
