import type {
  ReportDeliveryChannel,
  ReportFrequency,
  ReportSectionKey,
  SectionFieldMapping,
  SectionToolMapping
} from "./report-settings";

/**
 * Request shapes for the Reports and Report Settings APIs, mirroring the
 * backend's Zod DTOs exactly. Those DTOs are `.strict()`, so an extra field is a
 * 400 rather than a field quietly ignored - which is why these are modelled
 * rather than left as loose records.
 */

export interface ListReportsQuery {
  applicationId?: string;
  /** `YYYY-MM-DD`, inclusive, compared against `reportDate`. */
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface CreateReportSettingsRequest {
  applicationId: string;
  isEnabled: boolean;
  reportTime: string;
  timezone: string;
  reportFrequency: ReportFrequency;
  deliveryChannel: ReportDeliveryChannel;
  /** Required by the backend whenever `deliveryChannel` is WHATSAPP. */
  deliveryDestination?: string;
  selectedSections: ReportSectionKey[];
  /** Every selected section must have an entry in both mappings. */
  sectionToolMapping: SectionToolMapping;
  sectionFieldMapping: SectionFieldMapping;
}

/**
 * Every field optional, but at least one must be present.
 *
 * The three collection-valued fields **replace** what is stored rather than
 * merging into it - the use case merges with `??`, so a partial
 * `sectionToolMapping` would drop every entry it omits. Send the whole object or
 * none of it.
 *
 * `deliveryDestination` cannot be cleared: `undefined` means "keep the stored
 * one", and the backend has no route that removes it.
 */
export interface UpdateReportSettingsRequest {
  isEnabled?: boolean;
  reportTime?: string;
  timezone?: string;
  reportFrequency?: ReportFrequency;
  deliveryChannel?: ReportDeliveryChannel;
  deliveryDestination?: string;
  selectedSections?: ReportSectionKey[];
  sectionToolMapping?: SectionToolMapping;
  sectionFieldMapping?: SectionFieldMapping;
}
