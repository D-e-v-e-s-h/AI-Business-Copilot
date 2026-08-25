import type { ActivityLogger } from "../../activity-logs/domain/ports/activity-logger.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type {
  ReportDeliveryChannel,
  ReportFrequency,
  ReportSectionKey,
  ReportSettings,
  SectionFieldMapping,
  SectionToolMapping
} from "../domain/entities/report-settings.entity.js";
import type { ReportSettingsRepository } from "../domain/repository/report-settings.repository.js";
import { findIncompleteSectionMappings } from "../domain/services/section-mapping.service.js";

export type UpdateReportSettingsInput = {
  companyId: string;
  /** The acting user, from the verified JWT — recorded on the activity log. */
  userId: string;
  reportSettingId: string;
  isEnabled?: boolean;
  reportTime?: string;
  timezone?: string;
  reportFrequency?: ReportFrequency;
  deliveryChannel?: ReportDeliveryChannel;
  selectedSections?: ReportSectionKey[];
  sectionToolMapping?: SectionToolMapping;
  sectionFieldMapping?: SectionFieldMapping;
};

/**
 * `PATCH /api/report-settings/:reportSettingId`. The "only enabled sections
 * require a mapping" rule is checked against the *merged* result, so a request
 * that selects a new section without mapping it is rejected even though the
 * body alone looks valid — and so a request that only replaces a mapping is
 * still checked against the already-stored selection.
 */
/** Field names only, never their values — the same rule as integration updates. */
const changedFieldNames = (input: UpdateReportSettingsInput): string[] =>
  Object.entries(input)
    .filter(([key, value]) => value !== undefined && key !== "companyId" && key !== "userId" && key !== "reportSettingId")
    .map(([key]) => key)
    .sort();

export class UpdateReportSettingsUseCase {
  public constructor(
    private readonly reportSettingsRepository: ReportSettingsRepository,
    private readonly activityLogger?: ActivityLogger
  ) {}

  public async execute(input: UpdateReportSettingsInput): Promise<ReportSettings> {
    const existing = await this.reportSettingsRepository.findById(input.companyId, input.reportSettingId);

    if (!existing) {
      throw new AppError("Report settings not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    const merged: ReportSettings = {
      ...existing,
      isEnabled: input.isEnabled ?? existing.isEnabled,
      reportTime: input.reportTime ?? existing.reportTime,
      timezone: input.timezone ?? existing.timezone,
      reportFrequency: input.reportFrequency ?? existing.reportFrequency,
      deliveryChannel: input.deliveryChannel ?? existing.deliveryChannel,
      selectedSections: input.selectedSections ?? existing.selectedSections,
      sectionToolMapping: input.sectionToolMapping ?? existing.sectionToolMapping,
      sectionFieldMapping: input.sectionFieldMapping ?? existing.sectionFieldMapping,
      updatedAt: new Date().toISOString()
    };

    const mappingErrors = findIncompleteSectionMappings(
      merged.selectedSections,
      merged.sectionToolMapping,
      merged.sectionFieldMapping
    );

    if (Object.keys(mappingErrors).length > 0) {
      throw new AppError("Validation failed", 400, ERROR_CODES.VALIDATION_ERROR, mappingErrors);
    }

    await this.reportSettingsRepository.update(merged);

    // Excalidraw trigger table: "Report Settings Updated → Create activity log."
    // `isEnabled` is called out because switching reporting off is the change an
    // owner is most likely to need to trace later.
    await this.activityLogger?.record({
      companyId: merged.companyId,
      userId: input.userId,
      action: "UPDATE",
      resource: "REPORT_SETTINGS",
      resourceId: merged.reportSettingId,
      metadata: {
        applicationId: merged.applicationId,
        isEnabled: merged.isEnabled,
        updatedFields: changedFieldNames(input)
      }
    });

    return merged;
  }
}
