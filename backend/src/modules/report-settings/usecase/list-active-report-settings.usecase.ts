import type { ReportSettings } from "../domain/entities/report-settings.entity.js";
import type { ReportSettingsRepository } from "../domain/repository/report-settings.repository.js";

/**
 * Internal-only use case for the Milestone 16 scheduler: every enabled report
 * setting across every tenant.
 *
 * It has no controller, no route and no permission by design. The scheduler is
 * a trusted internal process running without a user, so there is no companyId
 * to scope by and nothing for the RBAC layer to check; exposing this over HTTP
 * would leak one tenant's configuration to another and is never done.
 */
export class ListActiveReportSettingsUseCase {
  public constructor(private readonly reportSettingsRepository: ReportSettingsRepository) {}

  public async execute(): Promise<ReportSettings[]> {
    return this.reportSettingsRepository.listEnabledAcrossCompanies();
  }
}
