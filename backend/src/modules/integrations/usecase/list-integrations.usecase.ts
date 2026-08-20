import type { Integration, IntegrationStatus } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

export type ListIntegrationsInput = {
  companyId: string;
  page: number;
  limit: number;
  status?: IntegrationStatus;
};

export type ListIntegrationsResult = {
  items: Integration[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export class ListIntegrationsUseCase {
  public constructor(private readonly integrationRepository: IntegrationRepository) {}

  public async execute(input: ListIntegrationsInput): Promise<ListIntegrationsResult> {
    const { items, total } = await this.integrationRepository.listByCompany(input.companyId, {
      page: input.page,
      limit: input.limit,
      status: input.status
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
