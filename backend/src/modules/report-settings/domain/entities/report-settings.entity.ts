/**
 * The four data-driven report sections of Architecture_Design.excalidraw's
 * "ANALYTICAL REPORT DESIGN". Business Summary and Recommendations are
 * deliberately absent: the Excalidraw states they "are generated from the
 * fetched report data and do not require direct tool mappings", so they are
 * never selected, never mapped, and always present in the rendered report.
 */
export const REPORT_SECTIONS = ["salesTrend", "categoryWiseSales", "topProducts", "lowStockProducts"] as const;

export type ReportSectionKey = (typeof REPORT_SECTIONS)[number];

/**
 * Only DAILY / WHATSAPP are named by the architecture ("Daily Analytics Report",
 * `"deliveryChannel": "WHATSAPP"`). The Excalidraw notes say the collection
 * "supports future report frequencies" and "future delivery channels" — those
 * future values are not defined anywhere, so they are not invented here.
 */
export const REPORT_FREQUENCIES = ["DAILY"] as const;

export type ReportFrequency = (typeof REPORT_FREQUENCIES)[number];

export const REPORT_DELIVERY_CHANNELS = ["WHATSAPP"] as const;

export type ReportDeliveryChannel = (typeof REPORT_DELIVERY_CHANNELS)[number];

/**
 * A deterministic dot-separated path into the customer's raw API response
 * (e.g. `"month"`, or `"data.month"` when the rows are nested). Resolution
 * rules live in reports/domain/services/field-path.service.ts.
 */
export type ReportFieldPath = string;

export type LabelValueFieldMapping = {
  labelField: ReportFieldPath;
  valueField: ReportFieldPath;
};

export type NameValueFieldMapping = {
  nameField: ReportFieldPath;
  valueField: ReportFieldPath;
};

export type NameStockFieldMapping = {
  nameField: ReportFieldPath;
  stockField: ReportFieldPath;
};

/**
 * Maps each enabled data-driven section to the Tool Registry toolId that
 * retrieves its data (Architecture_Design.excalidraw: "Maps enabled data-driven
 * report sections to the specific Tool Registry toolId used to retrieve their
 * data. Only enabled sections require a mapping.").
 */
export type SectionToolMapping = Partial<Record<ReportSectionKey, string>>;

/**
 * Tells the report generator exactly which fields of the customer's existing
 * API response carry each section's business values, so customers never have
 * to change their APIs and the backend never guesses which field is a metric.
 *
 * Field names are section-specific by design: a trend/pie point is a
 * label + value, a product row is a name + value, and a low-stock row is a
 * name + stock level.
 */
export type SectionFieldMapping = {
  salesTrend?: LabelValueFieldMapping;
  categoryWiseSales?: LabelValueFieldMapping;
  topProducts?: NameValueFieldMapping;
  lowStockProducts?: NameStockFieldMapping;
};

/**
 * ReportSettings entity (Architecture_Design.excalidraw "report_settings"
 * collection — one document per application). `sectionFieldMapping` is the one
 * field not drawn in the Excalidraw: it was added by explicit decision in
 * Milestone 15 as the configuration source that lets an arbitrary customer API
 * response be normalized deterministically, without convention-based guessing
 * and without requiring the customer to change their API.
 *
 * `reportTime`, `timezone`, `reportFrequency` and `deliveryChannel` are stored
 * and exposed here but not acted upon: scheduling and WhatsApp delivery are
 * out of scope for this milestone.
 */
export interface ReportSettings {
  reportSettingId: string;
  companyId: string;
  applicationId: string;
  isEnabled: boolean;
  /** 24-hour "HH:MM". */
  reportTime: string;
  /** IANA timezone name, e.g. "Asia/Kolkata". */
  timezone: string;
  reportFrequency: ReportFrequency;
  deliveryChannel: ReportDeliveryChannel;
  selectedSections: ReportSectionKey[];
  sectionToolMapping: SectionToolMapping;
  sectionFieldMapping: SectionFieldMapping;
  createdAt: string;
  updatedAt: string;
}
