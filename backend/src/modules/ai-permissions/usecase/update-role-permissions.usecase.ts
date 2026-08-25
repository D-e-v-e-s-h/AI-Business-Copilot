import { randomUUID } from "node:crypto";

import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import { isAvailablePermission } from "../domain/constants/available-permissions.js";
import type { AiPermission } from "../domain/entities/ai-permission.entity.js";
import type { AiRoleLookup } from "../domain/ports/ai-role-lookup.js";
import type { PermissionCacheInvalidator } from "../domain/ports/permission-cache-invalidator.js";
import type { AiPermissionRepository } from "../domain/repository/ai-permission.repository.js";

export type UpdateRolePermissionsInput = {
  /** Always from the verified JWT — never from the request. */
  companyId: string;
  roleId: string;
  /** The role's complete new permission set; an empty array revokes everything. */
  permissions: string[];
};

/**
 * De-duplicates while preserving the caller's order. The stored value is a set
 * by meaning — `permissions.includes(...)` is how Milestone 7 evaluates it — so
 * a repeated entry changes nothing and is not worth a 400; keeping first-seen
 * order makes the write deterministic without reordering what was sent.
 */
const distinct = (permissions: readonly string[]): string[] => [...new Set(permissions)];

/**
 * `PATCH /api/access-control/roles/:roleId/permissions` — "Update permissions
 * assigned to a role".
 *
 * The body is the role's *complete* permission set, not a delta: decision 8
 * stores one document per role holding one array, and Milestone 7 reads that
 * array as the whole answer, so a partial update has nothing to mean.
 *
 * The vocabulary is validated here as well as in the DTO. The request schema
 * gives the client a field-level 400, while this check keeps the rule true for
 * any caller that reaches the use case without HTTP — the same reason Milestone
 * 15 validates its report date inside the use case rather than relying on Zod.
 */
export class UpdateRolePermissionsUseCase {
  public constructor(
    private readonly aiRoleLookup: AiRoleLookup,
    private readonly aiPermissionRepository: AiPermissionRepository,
    private readonly cacheInvalidator: PermissionCacheInvalidator
  ) {}

  public async execute(input: UpdateRolePermissionsInput): Promise<AiPermission> {
    const role = await this.aiRoleLookup.execute(input.companyId, input.roleId);

    const unknown = input.permissions.filter((permission) => !isAvailablePermission(permission));

    if (unknown.length > 0) {
      throw new AppError("Unknown permission.", 400, ERROR_CODES.VALIDATION_ERROR, {
        permissions: `Unknown permission: ${unknown.join(", ")}`
      });
    }

    const permissions = distinct(input.permissions);
    const now = new Date().toISOString();
    const existing = await this.aiPermissionRepository.findByRole(input.companyId, role.aiRoleId);

    const updated: AiPermission = existing
      ? { ...existing, permissions, isActive: true, updatedAt: now }
      : {
          permissionId: randomUUID(),
          roleId: role.aiRoleId,
          companyId: input.companyId,
          permissions,
          isActive: true,
          createdAt: now,
          updatedAt: now
        };

    await this.aiPermissionRepository.save(updated);

    // Milestone 7 caches by the *main application* role string, which is why the
    // role lookup above is needed even when the document already exists: the
    // cache key has no `roleId` in it.
    await this.cacheInvalidator.invalidate(input.companyId, role.mappedMainRole);

    return updated;
  }
}
