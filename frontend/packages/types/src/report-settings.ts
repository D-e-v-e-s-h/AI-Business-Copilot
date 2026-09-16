/**
 * Mirrors `ReportSettingsResponse` from `/api/report-settings`, and the frozen
 * `report_settings` collection the canvas defines.
 *
 * "1 per application" (Architecture_Design.excalidraw): the settings document is
 * fetched by `applicationId` and updated by `reportSettingId`, which is why both
 * ids matter to a caller.
 */

/** The four report sections the frozen Report Generation Flow renders. */
export const REPORT_SECTIONS = ["salesTrend", "categoryWiseSales", "topProducts", "lowStockProducts"] as const;
export type ReportSectionKey = (typeof REPORT_SECTIONS)[number];

/**
 * Single-valued today. Kept as a list rather than a literal because the backend
 * validates against an enum, and a UI that renders the enum cannot go stale when
 * a value is added to it.
 */
export const REPORT_FREQUENCIES = ["DAILY"] as const;
export type ReportFrequency = (typeof REPORT_FREQUENCIES)[number];

export const REPORT_DELIVERY_CHANNELS = ["WHATSAPP"] as const;
export type ReportDeliveryChannel = (typeof REPORT_DELIVERY_CHANNELS)[number];

/**
 * A dotted path into the customer's own API response, e.g. `data.items.month`.
 * Array indices are rejected by the backend: a mapping addresses a shape, not
 * one row of it.
 */
export type ReportFieldPath = string;

export interface LabelValueFieldMapping {
  labelField: ReportFieldPath;
  valueField: ReportFieldPath;
}

export interface NameValueFieldMapping {
  nameField: ReportFieldPath;
  valueField: ReportFieldPath;
}

export interface NameStockFieldMapping {
  nameField: ReportFieldPath;
  stockField: ReportFieldPath;
}

/**
 * Section -> the id of the generated tool whose response feeds it. The ids come
 * from the `POST /api/integrations/:id/generate-tools` response; the tool
 * registry is internal to the backend and exposes no listing of its own.
 */
export type SectionToolMapping = Partial<Record<ReportSectionKey, string>>;

/**
 * Section -> which fields of that tool's response carry the section's data, so
 * a customer maps their existing API shape instead of changing their API. Each
 * section takes a different pair, which is why this is not a uniform record.
 */
export interface SectionFieldMapping {
  salesTrend?: LabelValueFieldMapping;
  categoryWiseSales?: LabelValueFieldMapping;
  topProducts?: NameValueFieldMapping;
  lowStockProducts?: NameStockFieldMapping;
}

export interface ReportSettings {
  reportSettingId: string;
  companyId: string;
  applicationId: string;
  isEnabled: boolean;
  /** 24-hour `HH:MM`, interpreted in `timezone` rather than the server's. */
  reportTime: string;
  /** IANA name, e.g. `Asia/Kolkata`. */
  timezone: string;
  reportFrequency: ReportFrequency;
  deliveryChannel: ReportDeliveryChannel;
  /** E.164 phone number for WHATSAPP. Absent until one is configured. */
  deliveryDestination?: string;
  selectedSections: ReportSectionKey[];
  sectionToolMapping: SectionToolMapping;
  sectionFieldMapping: SectionFieldMapping;
  createdAt: string;
  updatedAt: string;
}
