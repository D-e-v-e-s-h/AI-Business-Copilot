import type { ReportSettings } from "../../../report-settings/domain/entities/report-settings.entity.js";

/**
 * The "Get All Active Report Settings" step of the M16 scheduler flow, shaped
 * like `ListActiveReportSettingsUseCase.execute`.
 *
 * Deliberately company-unscoped: the scheduler is a trusted internal process
 * with no JWT and no companyId, so it cannot ask "which of my company's
 * settings are due". This is the one query in the system that crosses tenants,
 * it is never reachable from a REST route, and every returned setting still
 * carries its own companyId/applicationId/reportSettingId — which is what the
 * downstream job re-validates before anything is generated.
 */
export interface ActiveReportSettingsPort {
  execute(): Promise<ReportSettings[]>;
}
