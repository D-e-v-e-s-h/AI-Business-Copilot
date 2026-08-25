import type { PermissionCacheInvalidator } from "../../ai-permissions/domain/ports/permission-cache-invalidator.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { AiRole } from "../domain/entities/ai-role.entity.js";
import type { AiRoleRepository } from "../domain/repository/ai-role.repository.js";
import { assertRoleNamesNotReserved } from "./reserved-role.guard.js";

export type UpdateAiRoleInput = {
  /** Always from the verified JWT — never from the request. */
  companyId: string;
  aiRoleId: string;
  roleName?: string;
  mappedMainRole?: string;
};

/**
 * `PATCH /api/access-control/roles/:roleId`.
 *
 * `isActive` is deliberately not updatable here: the frozen table gives
 * activation and deactivation their own rows, their own permissions
 * (`role:activate` / `role:deactivate`) and their own use cases, so accepting it
 * in this body would let `role:update` alone switch a role on or off.
 */
export class UpdateAiRoleUseCase {
  public constructor(
    private readonly aiRoleRepository: AiRoleRepository,
    private readonly cacheInvalidator: PermissionCacheInvalidator
  ) {}

  public async execute(input: UpdateAiRoleInput): Promise<AiRole> {
    const existing = await this.aiRoleRepository.findById(input.companyId, input.aiRoleId);

    if (!existing) {
      throw new AppError("AI role not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    assertRoleNamesNotReserved(input.roleName, input.mappedMainRole);

    if (input.roleName !== undefined && input.roleName !== existing.roleName) {
      const duplicate = await this.aiRoleRepository.findByRoleName(input.companyId, input.roleName);

      if (duplicate && duplicate.aiRoleId !== existing.aiRoleId) {
        throw new AppError(
          `An AI role named "${input.roleName}" already exists for this company.`,
          409,
          ERROR_CODES.CONFLICT
        );
      }
    }

    const remapping = input.mappedMainRole !== undefined && input.mappedMainRole !== existing.mappedMainRole;

    // Only an active role can collide: decision 6 allows one *active* role per
    // mapping, and an inactive role is invisible to Milestone 7's lookup.
    if (remapping && existing.isActive) {
      const conflict = await this.aiRoleRepository.findActiveByMappedMainRole(input.companyId, input.mappedMainRole!);

      if (conflict && conflict.aiRoleId !== existing.aiRoleId) {
        throw new AppError(
          `An active AI role is already mapped to "${input.mappedMainRole}" for this company.`,
          409,
          ERROR_CODES.CONFLICT
        );
      }
    }

    const updated: AiRole = {
      ...existing,
      roleName: input.roleName ?? existing.roleName,
      mappedMainRole: input.mappedMainRole ?? existing.mappedMainRole,
      updatedAt: new Date().toISOString()
    };

    await this.aiRoleRepository.save(updated);

    // Both sides of a remapping are invalidated: the old main role must stop
    // resolving to this role's permissions, and the new one must stop resolving
    // to whatever it resolved to before (usually the empty fallback).
    await this.cacheInvalidator.invalidate(existing.companyId, existing.mappedMainRole);

    if (updated.mappedMainRole !== existing.mappedMainRole) {
      await this.cacheInvalidator.invalidate(updated.companyId, updated.mappedMainRole);
    }

    return updated;
  }
}
