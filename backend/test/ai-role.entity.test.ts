import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_ROLE_NAMES } from "../src/modules/ai-permissions/domain/constants/default-permission-matrix.js";
import { isReservedRoleName, RESERVED_ROLE_NAMES } from "../src/modules/ai-roles/domain/entities/ai-role.entity.js";

test("the reserved role names are exactly the six predefined roles", () => {
  assert.deepEqual([...RESERVED_ROLE_NAMES], [...DEFAULT_ROLE_NAMES]);
  assert.equal(RESERVED_ROLE_NAMES.length, 6);
});

test("every predefined role name is reserved", () => {
  for (const name of DEFAULT_ROLE_NAMES) {
    assert.equal(isReservedRoleName(name), true, `${name} must be reserved`);
  }
});

test("a custom role name is not reserved", () => {
  for (const name of ["Warehouse Supervisor", "Regional Manager", "Auditor", "Admin Assistant", "Superadmin"]) {
    assert.equal(isReservedRoleName(name), false, `${name} must not be reserved`);
  }
});

test("the reservation is exact and case-sensitive, matching Milestone 7's role lookup", () => {
  // Milestone 7 compares the JWT `role` claim to `mappedMainRole` with an exact
  // Firestore equality filter, so "admin" is a genuinely different main role
  // from "Admin" and shadows nothing.
  assert.equal(isReservedRoleName("admin"), false);
  assert.equal(isReservedRoleName("ADMIN"), false);
  assert.equal(isReservedRoleName("super admin"), false);
  assert.equal(isReservedRoleName("Admin"), true);
});

test("surrounding whitespace does not smuggle a reserved name through", () => {
  assert.equal(isReservedRoleName("  Admin  "), true);
  assert.equal(isReservedRoleName("\tSuper Admin\n"), true);
});

test("an empty name is not reserved", () => {
  assert.equal(isReservedRoleName(""), false);
  assert.equal(isReservedRoleName("   "), false);
});
