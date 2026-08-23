import type { ReportSettings } from "../../../report-settings/domain/entities/report-settings.entity.js";

/**
 * Company-scoped read of an application's report settings, shaped like
 * `GetReportSettingsUseCase.execute` (which throws 404 NOT_FOUND when none
 * exist). Report generation reads settings through this port so it never
 * depends on Firestore, and so tenant isolation stays in one place.
 */
export interface ReportSettingsLookupPort {
  execute(companyId: string, applicationId: string): Promise<ReportSettings>;
}
