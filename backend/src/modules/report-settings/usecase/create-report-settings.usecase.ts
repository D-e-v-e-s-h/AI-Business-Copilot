import { randomUUID } from "node:crypto";

import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { ApplicationLookup } from "../domain/ports/application-lookup.js";
import type {
  ReportDeliveryChannel,
  ReportFrequency,
  ReportSectionKey,
  ReportSettings,
  SectionFieldMapping,
  SectionToolMapping
} from "../domain/entities/report-settings.entity.js";
import type { ReportSettingsRepository } from "../domain/repository/report-settings.repository.js";
import { findDeliveryDestinationErrors } from "../domain/services/delivery-destination.service.js";
import { findIncompleteSectionMappings } from "../domain/services/section-mapping.service.js";

export type CreateReportSettingsInput = {
  companyId: string;
  applicationId: string;
  isEnabled: boolean;
  reportTime: string;
  timezone: string;
  reportFrequency: ReportFrequency;
  deliveryChannel: ReportDeliveryChannel;
  deliveryDestination?: string;
  selectedSections: ReportSectionKey[];
  sectionToolMapping: SectionToolMapping;
  sectionFieldMapping: SectionFieldMapping;
};

export class CreateReportSettingsUseCase {
  public constructor(
    private readonly reportSettingsRepository: ReportSettingsRepository,
    private readonly applicationLookup: ApplicationLookup
  ) {}

  public async execute(input: CreateReportSettingsInput): Promise<ReportSettings> {
    // Throws 404 NOT_FOUND for a missing or cross-company applicationId.
    await this.applicationLookup.execute(input.companyId, input.applicationId);

    const errors = {
      ...findIncompleteSectionMappings(input.selectedSections, input.sectionToolMapping, input.sectionFieldMapping),
      // Also enforced by the create DTO. Repeated here so the rule holds for
      // any caller of the use case, and so create and update apply one rule
      // from one place rather than two that can drift.
      ...findDeliveryDestinationErrors(input.deliveryChannel, input.deliveryDestination)
    };

    if (Object.keys(errors).length > 0) {
      throw new AppError("Validation failed", 400, ERROR_CODES.VALIDATION_ERROR, errors);
    }

    // "Report Settings (1 per application)" — Architecture_Design.excalidraw.
    const existing = await this.reportSettingsRepository.findByApplication(input.companyId, input.applicationId);

    if (existing) {
      throw new AppError("Report settings already exist for this application.", 409, ERROR_CODES.CONFLICT);
    }

    const now = new Date().toISOString();

    const reportSettings: ReportSettings = {
      reportSettingId: randomUUID(),
      companyId: input.companyId,
      applicationId: input.applicationId,
      isEnabled: input.isEnabled,
      reportTime: input.reportTime,
      timezone: input.timezone,
      reportFrequency: input.reportFrequency,
      deliveryChannel: input.deliveryChannel,
      deliveryDestination: input.deliveryDestination,
      selectedSections: input.selectedSections,
      sectionToolMapping: input.sectionToolMapping,
      sectionFieldMapping: input.sectionFieldMapping,
      createdAt: now,
      updatedAt: now
    };

    await this.reportSettingsRepository.create(reportSettings);

    return reportSettings;
  }
}
