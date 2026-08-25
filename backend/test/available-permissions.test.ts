import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  AVAILABLE_PERMISSIONS,
  isAvailablePermission
} from "../src/modules/ai-permissions/domain/constants/available-permissions.js";
import {
  DEFAULT_PERMISSION_MATRIX,
  DEFAULT_ROLE_NAMES
} from "../src/modules/ai-permissions/domain/constants/default-permission-matrix.js";

const sourceRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

test("the vocabulary is the frozen Final Permission List: 25 entries, no duplicates", () => {
  assert.equal(AVAILABLE_PERMISSIONS.length, 25);
  assert.equal(new Set(AVAILABLE_PERMISSIONS).size, 25);
});

test("isAvailablePermission accepts every listed permission and rejects anything else", () => {
  for (const permission of AVAILABLE_PERMISSIONS) {
    assert.equal(isAvailablePermission(permission), true);
  }

  // Decision 2: the Excalidraw's AI_PERMISSIONS example document is
  // illustrative. None of its values is enforced anywhere, so none is valid.
  for (const illustrative of ["ai:chat", "ai:analytics:view", "ai:reports:view", "ai:settings:update"]) {
    assert.equal(isAvailablePermission(illustrative), false, `${illustrative} must not be accepted`);
  }

  assert.equal(isAvailablePermission("integration:delete"), false);
  assert.equal(isAvailablePermission("role:delete"), false);
  assert.equal(isAvailablePermission(""), false);
});

test("every permission granted by Milestone 7's frozen matrix is in the vocabulary", () => {
  for (const role of DEFAULT_ROLE_NAMES) {
    for (const permission of DEFAULT_PERMISSION_MATRIX[role]) {
      assert.equal(
        isAvailablePermission(permission),
        true,
        `${role} is granted "${permission}", which the vocabulary does not contain`
      );
    }
  }
});

test("every permission in the vocabulary is granted to Super Admin by the frozen matrix", () => {
  // The two constants are deliberately not imported into one another — this
  // assertion is what keeps them from drifting apart. Super Admin holds the
  // complete set in the frozen matrix, so it is the natural cross-check.
  const superAdmin = new Set(DEFAULT_PERMISSION_MATRIX["Super Admin"]);

  for (const permission of AVAILABLE_PERMISSIONS) {
    assert.equal(superAdmin.has(permission), true, `"${permission}" is not granted to Super Admin`);
  }

  assert.equal(superAdmin.size, AVAILABLE_PERMISSIONS.length);
});

/** Every `requirePermission("…")` string in the application's route files. */
const enforcedPermissions = (): Array<{ permission: string; file: string }> => {
  const found: Array<{ permission: string; file: string }> = [];

  for (const entry of readdirSync(sourceRoot, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".routes.ts")) {
      continue;
    }

    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    const source = readFileSync(file, "utf8");

    for (const match of source.matchAll(/requirePermission\("([^"]+)"/g)) {
      found.push({ permission: match[1], file: path.relative(sourceRoot, file) });
    }
  }

  return found;
};

test("every permission the route files actually enforce exists in the vocabulary", () => {
  // An executable version of decision 2: the vocabulary a role can be granted
  // must be the vocabulary the middleware asks for. A permission enforced by a
  // route but missing here would be ungrantable through the Access Control API;
  // the reverse is fine (a permission may exist before its routes do).
  const enforced = enforcedPermissions();

  assert.ok(enforced.length >= 31, `expected the route files to enforce at least 31 permissions, found ${enforced.length}`);

  for (const { permission, file } of enforced) {
    assert.equal(isAvailablePermission(permission), true, `${file} enforces "${permission}", which is not grantable`);
  }
});
