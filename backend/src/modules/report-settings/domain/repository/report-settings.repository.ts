import type { ReportSettings } from "../entities/report-settings.entity.js";

/**
 * Every request-serving method is company-scoped: report settings reached
 * through a REST route are never resolved across tenants, matching
 * IntegrationRepository/AnalyticsRepository.
 *
 * `listEnabledAcrossCompanies` is the single deliberate exception, added in
 * Milestone 16 for the background scheduler, which has no JWT and therefore no
 * companyId to scope by. It is internal-only — no controller, route or DTO
 * reaches it — and it neither replaces nor relaxes the scoped methods above.
 */
export interface ReportSettingsRepository {
  create(reportSettings: ReportSettings): Promise<void>;
  update(reportSettings: ReportSettings): Promise<void>;
  findById(companyId: string, reportSettingId: string): Promise<ReportSettings | null>;
  findByApplication(companyId: string, applicationId: string): Promise<ReportSettings | null>;
  /**
   * Every enabled report setting of every company. Each document keeps its own
   * companyId/applicationId/reportSettingId, which is what lets the scheduler
   * hand each report back to the tenant-scoped path it belongs to.
   */
  listEnabledAcrossCompanies(): Promise<ReportSettings[]>;
}
