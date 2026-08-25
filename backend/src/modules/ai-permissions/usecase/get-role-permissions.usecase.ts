import type { AiRoleLookup } from "../domain/ports/ai-role-lookup.js";
import type { AiPermissionRepository } from "../domain/repository/ai-permission.repository.js";

export type RolePermissionsResult = {
  roleId: string;
  permissions: string[];
  /** Null until the role has been given a permission document. */
  createdAt: string | null;
  updatedAt: string | null;
};

/**
 * `GET /api/access-control/roles/:roleId/permissions`.
 *
 * A role with no permission document yet reads as an empty list rather than a
 * 404: the role exists, it simply grants nothing, which is exactly what
 * Milestone 7 resolves it to (a custom role has no default-matrix fallback).
 * The 404 that *is* possible comes from the role lookup — a missing role and
 * another company's role are indistinguishable, as everywhere else.
 */
export class GetRolePermissionsUseCase {
  public constructor(
    private readonly aiRoleLookup: AiRoleLookup,
    private readonly aiPermissionRepository: AiPermissionRepository
  ) {}

  public async execute(companyId: string, roleId: string): Promise<RolePermissionsResult> {
    const role = await this.aiRoleLookup.execute(companyId, roleId);

    const stored = await this.aiPermissionRepository.findByRole(companyId, role.aiRoleId);

    if (!stored) {
      return { roleId: role.aiRoleId, permissions: [], createdAt: null, updatedAt: null };
    }

    return {
      roleId: role.aiRoleId,
      permissions: stored.permissions,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt
    };
  }
}
