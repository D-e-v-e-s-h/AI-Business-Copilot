import type {
  ReportDeliveryChannel,
  ReportFrequency,
  ReportSectionKey,
  ReportSettings,
  SectionFieldMapping,
  SectionToolMapping
} from "../domain/entities/report-settings.entity.js";

/**
 * Report settings contain no secrets (credentials live on the Integration), so
 * every stored field is exposed — including both mappings, which the future
 * frontend needs in order to render and edit them.
 */
export interface ReportSettingsResponse {
  reportSettingId: string;
  companyId: string;
  applicationId: string;
  isEnabled: boolean;
  reportTime: string;
  timezone: string;
  reportFrequency: ReportFrequency;
  deliveryChannel: ReportDeliveryChannel;
  selectedSections: ReportSectionKey[];
  sectionToolMapping: SectionToolMapping;
  sectionFieldMapping: SectionFieldMapping;
  createdAt: string;
  updatedAt: string;
}

export const toReportSettingsResponse = (settings: ReportSettings): ReportSettingsResponse => ({
  reportSettingId: settings.reportSettingId,
  companyId: settings.companyId,
  applicationId: settings.applicationId,
  isEnabled: settings.isEnabled,
  reportTime: settings.reportTime,
  timezone: settings.timezone,
  reportFrequency: settings.reportFrequency,
  deliveryChannel: settings.deliveryChannel,
  selectedSections: settings.selectedSections,
  sectionToolMapping: settings.sectionToolMapping,
  sectionFieldMapping: settings.sectionFieldMapping,
  createdAt: settings.createdAt,
  updatedAt: settings.updatedAt
});
