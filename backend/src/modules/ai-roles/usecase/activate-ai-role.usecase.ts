import type { PermissionCacheInvalidator } from "../../ai-permissions/domain/ports/permission-cache-invalidator.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { AiRole } from "../domain/entities/ai-role.entity.js";
import type { AiRoleRepository } from "../domain/repository/ai-role.repository.js";

/**
 * `PATCH /api/access-control/roles/:roleId/activate`.
 *
 * Activation is the one transition that can break decision 6's
 * one-active-role-per-mapping rule, because a role may have been deactivated,
 * a replacement mapped to the same main role, and the original then switched
 * back on. It is therefore re-checked here rather than only at creation.
 * Deactivation needs no such check, which is why the two are separate use cases
 * (the Milestone 8 integration precedent).
 */
export class ActivateAiRoleUseCase {
  public constructor(
    private readonly aiRoleRepository: AiRoleRepository,
    private readonly cacheInvalidator: PermissionCacheInvalidator
  ) {}

  public async execute(companyId: string, aiRoleId: string): Promise<AiRole> {
    const existing = await this.aiRoleRepository.findById(companyId, aiRoleId);

    if (!existing) {
      throw new AppError("AI role not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    const conflict = await this.aiRoleRepository.findActiveByMappedMainRole(companyId, existing.mappedMainRole);

    // A role that is already active finds itself here — that is an idempotent
    // re-activation, not a conflict.
    if (conflict && conflict.aiRoleId !== existing.aiRoleId) {
      throw new AppError(
        `An active AI role is already mapped to "${existing.mappedMainRole}" for this company.`,
        409,
        ERROR_CODES.CONFLICT
      );
    }

    const updated: AiRole = { ...existing, isActive: true, updatedAt: new Date().toISOString() };

    await this.aiRoleRepository.save(updated);
    await this.cacheInvalidator.invalidate(updated.companyId, updated.mappedMainRole);

    return updated;
  }
}
