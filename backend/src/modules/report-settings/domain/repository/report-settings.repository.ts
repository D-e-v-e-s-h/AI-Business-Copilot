import type { ReportSettings } from "../entities/report-settings.entity.js";

/**
 * Every method is company-scoped: report settings are never resolved across
 * tenants, matching IntegrationRepository/AnalyticsRepository.
 */
export interface ReportSettingsRepository {
  create(reportSettings: ReportSettings): Promise<void>;
  update(reportSettings: ReportSettings): Promise<void>;
  findById(companyId: string, reportSettingId: string): Promise<ReportSettings | null>;
  findByApplication(companyId: string, applicationId: string): Promise<ReportSettings | null>;
}
