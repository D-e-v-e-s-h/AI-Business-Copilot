import assert from "node:assert/strict";
import test from "node:test";

import type { PermissionRepository } from "../src/modules/ai-permissions/domain/repository/permission.repository.js";
import { CheckPermissionUseCase } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";

const fakeRepository = (permissions: readonly string[]): PermissionRepository => ({
  getPermissionsForRole: async () => permissions
});

test("execute returns true when the repository's permission list includes the requested permission", async () => {
  const useCase = new CheckPermissionUseCase(fakeRepository(["analytics:view", "chat:conversation:view"]));

  const granted = await useCase.execute({ companyId: "company-1", role: "Manager", permission: "analytics:view" });

  assert.equal(granted, true);
});

test("execute returns false when the repository's permission list does not include the requested permission", async () => {
  const useCase = new CheckPermissionUseCase(fakeRepository(["chat:conversation:view"]));

  const granted = await useCase.execute({ companyId: "company-1", role: "Employee", permission: "analytics:view" });

  assert.equal(granted, false);
});
