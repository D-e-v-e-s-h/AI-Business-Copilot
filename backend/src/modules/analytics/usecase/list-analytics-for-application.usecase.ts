import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { Analytics } from "../domain/entities/analytics.entity.js";
import type { AnalyticsRepository } from "../domain/repository/analytics.repository.js";

export type ListAnalyticsForApplicationInput = {
  companyId: string;
  applicationId: string;
  from?: string;
  to?: string;
  limit: number;
};

export class ListAnalyticsForApplicationUseCase {
  public constructor(private readonly analyticsRepository: AnalyticsRepository) {}

  public async execute(input: ListAnalyticsForApplicationInput): Promise<Analytics[]> {
    if (input.from && input.to && input.from > input.to) {
      throw new AppError("'from' date must not be after 'to' date.", 400, ERROR_CODES.VALIDATION_ERROR, {
        from: "'from' must not be after 'to'"
      });
    }

    return this.analyticsRepository.listByApplication(input.companyId, input.applicationId, {
      from: input.from,
      to: input.to,
      limit: input.limit
    });
  }
}
