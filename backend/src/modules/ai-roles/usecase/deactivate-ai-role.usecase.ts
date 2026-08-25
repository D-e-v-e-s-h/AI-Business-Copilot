import type { PermissionCacheInvalidator } from "../../ai-permissions/domain/ports/permission-cache-invalidator.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { AiRole } from "../domain/entities/ai-role.entity.js";
import type { AiRoleRepository } from "../domain/repository/ai-role.repository.js";

/**
 * `PATCH /api/access-control/roles/:roleId/deactivate`.
 *
 * Deactivation is how a custom role is switched off — the frozen table defines
 * no delete row and the frozen matrix has no `role:delete` permission, so the
 * document survives and only stops being resolved.
 *
 * Milestone 7's lookup requires `isActive: true`, so afterwards a caller whose
 * JWT carries that main role resolves to no permissions at all (custom roles
 * have no default-matrix fallback) and every authorization check returns 403.
 * That is the intended meaning of switching a role off, and it is why the cache
 * must be dropped immediately rather than on its TTL.
 */
export class DeactivateAiRoleUseCase {
  public constructor(
    private readonly aiRoleRepository: AiRoleRepository,
    private readonly cacheInvalidator: PermissionCacheInvalidator
  ) {}

  public async execute(companyId: string, aiRoleId: string): Promise<AiRole> {
    const existing = await this.aiRoleRepository.findById(companyId, aiRoleId);

    if (!existing) {
      throw new AppError("AI role not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    const updated: AiRole = { ...existing, isActive: false, updatedAt: new Date().toISOString() };

    await this.aiRoleRepository.save(updated);
    await this.cacheInvalidator.invalidate(updated.companyId, updated.mappedMainRole);

    return updated;
  }
}
