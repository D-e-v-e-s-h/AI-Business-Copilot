import { randomUUID } from "node:crypto";

import type { PermissionCacheInvalidator } from "../../ai-permissions/domain/ports/permission-cache-invalidator.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { AiRole } from "../domain/entities/ai-role.entity.js";
import type { AiRoleRepository } from "../domain/repository/ai-role.repository.js";
import { assertRoleNamesNotReserved } from "./reserved-role.guard.js";

export type CreateAiRoleInput = {
  /** Always from the verified JWT — never from the request body. */
  companyId: string;
  roleName: string;
  mappedMainRole: string;
};

/**
 * `POST /api/access-control/roles`.
 *
 * A new role is created **active**: `isActive` is a boolean with no
 * PENDING-equivalent third state, the Excalidraw's own example document carries
 * `"isActive": true`, and a role that granted nothing until a second call is a
 * shape the architecture never describes. The one-active-mapping rule
 * (decision 6) therefore applies at creation, not only at activation.
 */
export class CreateAiRoleUseCase {
  public constructor(
    private readonly aiRoleRepository: AiRoleRepository,
    private readonly cacheInvalidator: PermissionCacheInvalidator
  ) {}

  public async execute(input: CreateAiRoleInput): Promise<AiRole> {
    assertRoleNamesNotReserved(input.roleName, input.mappedMainRole);

    const duplicateName = await this.aiRoleRepository.findByRoleName(input.companyId, input.roleName);

    if (duplicateName) {
      throw new AppError(`An AI role named "${input.roleName}" already exists for this company.`, 409, ERROR_CODES.CONFLICT);
    }

    const activeMapping = await this.aiRoleRepository.findActiveByMappedMainRole(input.companyId, input.mappedMainRole);

    if (activeMapping) {
      throw new AppError(
        `An active AI role is already mapped to "${input.mappedMainRole}" for this company.`,
        409,
        ERROR_CODES.CONFLICT
      );
    }

    const now = new Date().toISOString();

    const role: AiRole = {
      aiRoleId: randomUUID(),
      companyId: input.companyId,
      roleName: input.roleName,
      mappedMainRole: input.mappedMainRole,
      isActive: true,
      createdAt: now,
      updatedAt: now
    };

    await this.aiRoleRepository.save(role);

    // A brand-new mapping can still have a cached entry: the enforcement path
    // caches the *fallback* result — an empty permission list for a main role
    // it has never seen a document for — on the first request that used it, and
    // that entry would otherwise outlive this role by up to its TTL.
    await this.cacheInvalidator.invalidate(role.companyId, role.mappedMainRole);

    return role;
  }
}
