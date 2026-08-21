import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { Analytics } from "../domain/entities/analytics.entity.js";
import type { AnalyticsRepository } from "../domain/repository/analytics.repository.js";

export class GetAnalyticsUseCase {
  public constructor(private readonly analyticsRepository: AnalyticsRepository) {}

  public async execute(companyId: string, analyticsId: string): Promise<Analytics> {
    const analytics = await this.analyticsRepository.findById(companyId, analyticsId);

    if (!analytics) {
      throw new AppError("Analytics record not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return analytics;
  }
}
