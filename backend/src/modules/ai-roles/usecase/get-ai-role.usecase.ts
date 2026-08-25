import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { AiRole } from "../domain/entities/ai-role.entity.js";
import type { AiRoleRepository } from "../domain/repository/ai-role.repository.js";

/**
 * `GET /api/access-control/roles/:roleId`, and the single place the ownership
 * rule lives: a role that does not exist and a role belonging to another
 * company produce an identical 404, so a caller cannot probe them apart (the
 * Milestone 8 shape, reused by Milestones 19 and 21).
 *
 * The Milestone 22 permission use cases resolve their role through this same
 * use case — wired in as a structural `AiRoleLookup` port — so the rule is not
 * restated anywhere else.
 */
export class GetAiRoleUseCase {
  public constructor(private readonly aiRoleRepository: AiRoleRepository) {}

  public async execute(companyId: string, aiRoleId: string): Promise<AiRole> {
    const role = await this.aiRoleRepository.findById(companyId, aiRoleId);

    if (!role) {
      throw new AppError("AI role not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return role;
  }
}
