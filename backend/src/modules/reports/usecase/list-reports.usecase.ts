import type { StoredReport } from "../domain/entities/stored-report.entity.js";
import type { ReportRepository } from "../domain/repository/report.repository.js";

export type ListReportsInput = {
  companyId: string;
  applicationId?: string;
  from?: string;
  to?: string;
  page: number;
  limit: number;
};

export type ListReportsUseCaseResult = {
  items: StoredReport[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * `GET /api/reports`. Mirrors `ListAnalyticsUseCase`: the repository returns the
 * page and the total, and the use case shapes the frozen Chapter 9 pagination
 * envelope around them.
 *
 * `companyId` arrives from the controller, which reads it from the verified JWT
 * — it is never a query parameter, and the request DTO is `.strict()` so a
 * client that tries to supply one gets a 400 rather than being quietly ignored.
 *
 * `now` is injected so expiry is testable without waiting 90 days.
 */
export class ListReportsUseCase {
  public constructor(
    private readonly reportRepository: ReportRepository,
    private readonly now: () => Date = () => new Date()
  ) {}

  public async execute(input: ListReportsInput): Promise<ListReportsUseCaseResult> {
    const { items, total } = await this.reportRepository.listByCompany(input.companyId, {
      applicationId: input.applicationId,
      from: input.from,
      to: input.to,
      page: input.page,
      limit: input.limit,
      now: this.now()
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
