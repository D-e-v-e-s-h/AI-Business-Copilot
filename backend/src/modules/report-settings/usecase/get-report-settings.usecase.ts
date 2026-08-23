import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { ReportSettings } from "../domain/entities/report-settings.entity.js";
import type { ReportSettingsRepository } from "../domain/repository/report-settings.repository.js";

/**
 * `GET /api/report-settings/:applicationId` — report settings are addressed by
 * their application, since exactly one document exists per application.
 * Company-scoped: another company's settings surface as 404, never 403,
 * matching GetIntegrationUseCase/GetAnalyticsUseCase.
 */
export class GetReportSettingsUseCase {
  public constructor(private readonly reportSettingsRepository: ReportSettingsRepository) {}

  public async execute(companyId: string, applicationId: string): Promise<ReportSettings> {
    const reportSettings = await this.reportSettingsRepository.findByApplication(companyId, applicationId);

    if (!reportSettings) {
      throw new AppError("Report settings not found for this application.", 404, ERROR_CODES.NOT_FOUND);
    }

    return reportSettings;
  }
}
