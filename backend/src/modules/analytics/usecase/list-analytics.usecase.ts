import type { Analytics } from "../domain/entities/analytics.entity.js";
import type { AnalyticsRepository } from "../domain/repository/analytics.repository.js";

export type ListAnalyticsInput = {
  companyId: string;
  page: number;
  limit: number;
};

export type ListAnalyticsResult = {
  items: Analytics[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

export class ListAnalyticsUseCase {
  public constructor(private readonly analyticsRepository: AnalyticsRepository) {}

  public async execute(input: ListAnalyticsInput): Promise<ListAnalyticsResult> {
    const { items, total } = await this.analyticsRepository.listByCompany(input.companyId, {
      page: input.page,
      limit: input.limit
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
