import type { AiRole } from "../domain/entities/ai-role.entity.js";
import type { AiRoleRepository } from "../domain/repository/ai-role.repository.js";

export type ListAiRolesInput = {
  /** Always from the verified JWT — never from the request. */
  companyId: string;
  page: number;
  limit: number;
  isActive?: boolean;
};

export type ListAiRolesResult = {
  items: AiRole[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * `GET /api/access-control/roles` — "Get all AI roles".
 *
 * This lists the company's *persisted* AI roles. The six predefined roles are
 * deliberately not included: decision 5 keeps them immutable and un-seeded, so
 * they exist only as the frozen matrix compiled into
 * `default-permission-matrix.ts` and have no `aiRoleId`, `createdAt` or
 * `updatedAt` to report. Synthesising those values would put documents in this
 * listing that `GET /roles/:roleId` could not then resolve.
 */
export class ListAiRolesUseCase {
  public constructor(private readonly aiRoleRepository: AiRoleRepository) {}

  public async execute(input: ListAiRolesInput): Promise<ListAiRolesResult> {
    const { items, total } = await this.aiRoleRepository.listByCompany(input.companyId, {
      page: input.page,
      limit: input.limit,
      isActive: input.isActive
    });

    return {
      items,
      total,
      page: input.page,
      limit: input.limit,
      totalPages: Math.ceil(total / input.limit)
    };
  }
}
