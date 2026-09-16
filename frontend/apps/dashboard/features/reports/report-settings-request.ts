import type {
  CreateReportSettingsRequest,
  ReportDeliveryChannel,
  ReportFrequency,
  ReportSectionKey,
  ReportSettings,
  SectionFieldMapping,
  SectionToolMapping,
  UpdateReportSettingsRequest
} from "@copilot/types";
import { REPORT_SECTIONS } from "@copilot/types";

/**
 * The form's own shape, and the pure functions that move between it and the
 * backend's request bodies. Kept out of the component so the mapping rules —
 * which are the fiddly part of this feature — are readable on their own.
 *
 * No validation happens here. Every rule (the `HH:MM` pattern, the IANA
 * timezone, the E.164 destination, a field path without array indices, a
 * mapping for every selected section) is enforced by Zod and the use cases on
 * the server, and duplicating it would create two sources of truth that drift.
 */

/**
 * Each section needs a tool id and a pair of field paths, but the pair is named
 * differently per section — `labelField`/`valueField` for the two charts,
 * `nameField`/`valueField` for top products, `nameField`/`stockField` for low
 * stock. The form holds them positionally and the mapping functions below give
 * them their real names, so the inputs stay uniform.
 */
export interface SectionMappingValues {
  toolId: string;
  firstField: string;
  secondField: string;
}

export interface ReportSettingsFormValues {
  isEnabled: boolean;
  reportTime: string;
  timezone: string;
  reportFrequency: ReportFrequency;
  deliveryChannel: ReportDeliveryChannel;
  deliveryDestination: string;
  selectedSections: ReportSectionKey[];
  /** Held for every section, sent only for the selected ones. */
  sections: Record<ReportSectionKey, SectionMappingValues>;
}

/**
 * The DTO field names behind a section's positional pair, taken from the type
 * rather than written as free strings: renaming `stockField` in `@copilot/types`
 * breaks this table instead of silently detaching an error message from its
 * input.
 */
type SectionFieldKey<TSection extends ReportSectionKey> = keyof NonNullable<SectionFieldMapping[TSection]> & string;

export interface SectionDescriptor<TSection extends ReportSectionKey> {
  title: string;
  /** Labels shown to the user. */
  first: string;
  second: string;
  /**
   * The names the backend reports validation against. A bad field path comes
   * back as `body.sectionFieldMapping.<section>.<key>`, so the form needs the
   * real key to put the message beside the input that produced it.
   */
  firstKey: SectionFieldKey<TSection>;
  secondKey: SectionFieldKey<TSection>;
}

export const SECTION_LABELS: { [TSection in ReportSectionKey]: SectionDescriptor<TSection> } = {
  salesTrend: {
    title: "Sales trend",
    first: "Label field",
    second: "Value field",
    firstKey: "labelField",
    secondKey: "valueField"
  },
  categoryWiseSales: {
    title: "Category-wise sales",
    first: "Label field",
    second: "Value field",
    firstKey: "labelField",
    secondKey: "valueField"
  },
  topProducts: {
    title: "Top products",
    first: "Name field",
    second: "Value field",
    firstKey: "nameField",
    secondKey: "valueField"
  },
  lowStockProducts: {
    title: "Low stock products",
    first: "Name field",
    second: "Stock field",
    firstKey: "nameField",
    secondKey: "stockField"
  }
};

const emptySection = (): SectionMappingValues => ({ toolId: "", firstField: "", secondField: "" });

export const emptyReportSettingsValues = (): ReportSettingsFormValues => ({
  isEnabled: true,
  reportTime: "08:00",
  // The backend accepts any IANA name and validates it with Intl. UTC is never
  // derived from the browser here: a value read from the host would differ
  // between the server and client renders of this form.
  timezone: "UTC",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "",
  selectedSections: [],
  sections: {
    salesTrend: emptySection(),
    categoryWiseSales: emptySection(),
    topProducts: emptySection(),
    lowStockProducts: emptySection()
  }
});

/** The stored document, rendered back into the form's shape for editing. */
export const toFormValues = (settings: ReportSettings): ReportSettingsFormValues => {
  const { salesTrend, categoryWiseSales, topProducts, lowStockProducts } = settings.sectionFieldMapping;
  const toolOf = (section: ReportSectionKey): string => settings.sectionToolMapping[section] ?? "";

  return {
    isEnabled: settings.isEnabled,
    reportTime: settings.reportTime,
    timezone: settings.timezone,
    reportFrequency: settings.reportFrequency,
    deliveryChannel: settings.deliveryChannel,
    deliveryDestination: settings.deliveryDestination ?? "",
    selectedSections: [...settings.selectedSections],
    sections: {
      salesTrend: {
        toolId: toolOf("salesTrend"),
        firstField: salesTrend?.labelField ?? "",
        secondField: salesTrend?.valueField ?? ""
      },
      categoryWiseSales: {
        toolId: toolOf("categoryWiseSales"),
        firstField: categoryWiseSales?.labelField ?? "",
        secondField: categoryWiseSales?.valueField ?? ""
      },
      topProducts: {
        toolId: toolOf("topProducts"),
        firstField: topProducts?.nameField ?? "",
        secondField: topProducts?.valueField ?? ""
      },
      lowStockProducts: {
        toolId: toolOf("lowStockProducts"),
        firstField: lowStockProducts?.nameField ?? "",
        secondField: lowStockProducts?.stockField ?? ""
      }
    }
  };
};

/**
 * Both mappings are built from `selectedSections` alone, so deselecting a
 * section removes its entries rather than leaving them behind. The backend only
 * validates the sections that are selected, so a stale entry would never be
 * reported — it would simply sit in the document until it confused somebody.
 */
export const buildSectionToolMapping = (values: ReportSettingsFormValues): SectionToolMapping => {
  const mapping: SectionToolMapping = {};

  for (const section of REPORT_SECTIONS) {
    if (values.selectedSections.includes(section)) {
      mapping[section] = values.sections[section].toolId;
    }
  }

  return mapping;
};

export const buildSectionFieldMapping = (values: ReportSettingsFormValues): SectionFieldMapping => {
  const mapping: SectionFieldMapping = {};

  for (const section of REPORT_SECTIONS) {
    if (!values.selectedSections.includes(section)) {
      continue;
    }

    const { firstField, secondField } = values.sections[section];

    // Written out per section rather than indexed, so the field names stay
    // checked against the type instead of being assembled from strings.
    switch (section) {
      case "salesTrend":
        mapping.salesTrend = { labelField: firstField, valueField: secondField };
        break;
      case "categoryWiseSales":
        mapping.categoryWiseSales = { labelField: firstField, valueField: secondField };
        break;
      case "topProducts":
        mapping.topProducts = { nameField: firstField, valueField: secondField };
        break;
      case "lowStockProducts":
        mapping.lowStockProducts = { nameField: firstField, stockField: secondField };
        break;
    }
  }

  return mapping;
};

/** Sections in the canonical order, whatever order they were ticked in. */
const orderedSections = (values: ReportSettingsFormValues): ReportSectionKey[] =>
  REPORT_SECTIONS.filter((section) => values.selectedSections.includes(section));

export const toCreateRequest = (
  applicationId: string,
  values: ReportSettingsFormValues
): CreateReportSettingsRequest => ({
  applicationId,
  isEnabled: values.isEnabled,
  reportTime: values.reportTime,
  timezone: values.timezone,
  reportFrequency: values.reportFrequency,
  deliveryChannel: values.deliveryChannel,
  // Required by the backend for WHATSAPP; sent only when the user typed one, so
  // an empty box produces the backend's "required" message rather than a format
  // complaint about "".
  ...(values.deliveryDestination === "" ? {} : { deliveryDestination: values.deliveryDestination }),
  selectedSections: orderedSections(values),
  sectionToolMapping: buildSectionToolMapping(values),
  sectionFieldMapping: buildSectionFieldMapping(values)
});

const sameJson = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

/**
 * Only what changed.
 *
 * The three collection-valued fields are sent together or not at all. The use
 * case merges each with `??` and then validates the *merged* document, so a new
 * `selectedSections` without its mappings would be checked against the stored
 * ones — and a mapping pruned for a deselected section would only take effect if
 * the selection went with it. They describe one decision and travel as one.
 *
 * `deliveryDestination` is never sent empty: the merge reads `undefined` as
 * "keep what is stored", so there is no way to clear it, and "" would be a
 * format error rather than the removal the user meant.
 */
export const toUpdateRequest = (
  values: ReportSettingsFormValues,
  initial: ReportSettingsFormValues
): UpdateReportSettingsRequest => {
  const body: UpdateReportSettingsRequest = {};

  if (values.isEnabled !== initial.isEnabled) {
    body.isEnabled = values.isEnabled;
  }

  if (values.reportTime !== initial.reportTime) {
    body.reportTime = values.reportTime;
  }

  if (values.timezone !== initial.timezone) {
    body.timezone = values.timezone;
  }

  if (values.reportFrequency !== initial.reportFrequency) {
    body.reportFrequency = values.reportFrequency;
  }

  if (values.deliveryChannel !== initial.deliveryChannel) {
    body.deliveryChannel = values.deliveryChannel;
  }

  if (values.deliveryDestination !== initial.deliveryDestination && values.deliveryDestination !== "") {
    body.deliveryDestination = values.deliveryDestination;
  }

  const selectedSections = orderedSections(values);
  const sectionToolMapping = buildSectionToolMapping(values);
  const sectionFieldMapping = buildSectionFieldMapping(values);

  const mappingsChanged =
    !sameJson(selectedSections, orderedSections(initial)) ||
    !sameJson(sectionToolMapping, buildSectionToolMapping(initial)) ||
    !sameJson(sectionFieldMapping, buildSectionFieldMapping(initial));

  if (mappingsChanged) {
    body.selectedSections = selectedSections;
    body.sectionToolMapping = sectionToolMapping;
    body.sectionFieldMapping = sectionFieldMapping;
  }

  return body;
};
