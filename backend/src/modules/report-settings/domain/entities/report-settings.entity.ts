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
 * `reportTime` and `timezone` drive the Milestone 16 scheduler;
 * `deliveryChannel` and `deliveryDestination` drive Milestone 26 delivery.
 * `reportFrequency` is stored and exposed but not acted upon beyond its single
 * defined value.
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
  /**
   * Where the generated report is sent. Architecture_Design.excalidraw:
   * "deliveryDestination is required when deliveryChannel = WHATSAPP. For
   * WHATSAPP, this stores a single E.164 phone number."
   *
   * Optional on the *entity* even though it is required for every channel that
   * currently exists, because the field was added in Milestone 26 and documents
   * written before it genuinely do not carry one — the Firestore repository
   * casts stored data straight to this interface, so typing it `string` would
   * be a claim the data cannot honour. The requirement is enforced where it can
   * actually be checked: `findDeliveryDestinationErrors` on every write, and
   * again at delivery time, where a legacy document reports a configuration
   * failure instead of silently sending nowhere.
   */
  deliveryDestination?: string;
  selectedSections: ReportSectionKey[];
  sectionToolMapping: SectionToolMapping;
  sectionFieldMapping: SectionFieldMapping;
  createdAt: string;
  updatedAt: string;
}
