import type { AiPermission } from "../domain/entities/ai-permission.entity.js";
import type { RolePermissionsResult } from "../usecase/get-role-permissions.usecase.js";

/**
 * `companyId` is omitted (it could only echo the caller's own token back), and
 * so is `permissionId`: no route addresses a permission document by its id —
 * both frozen rows address it through `/roles/:roleId/permissions` — so
 * exposing the internal document id would invite a client to depend on
 * something the API has no way to accept back.
 *
 * `isActive` is likewise internal: Milestone 22 has no endpoint that sets it
 * false, and a role's on/off switch is `AiRole.isActive`, which the AI Roles
 * rows already report.
 */
export interface RolePermissionsResponse {
  roleId: string;
  permissions: string[];
  createdAt: string | null;
  updatedAt: string | null;
}

export const toRolePermissionsResponse = (result: RolePermissionsResult): RolePermissionsResponse => ({
  roleId: result.roleId,
  permissions: result.permissions,
  createdAt: result.createdAt,
  updatedAt: result.updatedAt
});

export const toUpdatedRolePermissionsResponse = (permission: AiPermission): RolePermissionsResponse => ({
  roleId: permission.roleId,
  permissions: permission.permissions,
  createdAt: permission.createdAt,
  updatedAt: permission.updatedAt
});
