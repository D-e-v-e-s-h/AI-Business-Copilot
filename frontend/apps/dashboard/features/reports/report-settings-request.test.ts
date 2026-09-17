import { describe, expect, it } from "vitest";
import type { ReportSettings } from "@copilot/types";

import {
  SECTION_LABELS,
  buildSectionFieldMapping,
  buildSectionToolMapping,
  emptyReportSettingsValues,
  toCreateRequest,
  toFormValues,
  toUpdateRequest,
  type ReportSettingsFormValues
} from "./report-settings-request";

/**
 * Milestone 46 exported this pure and left it untested. It is the fiddliest
 * mapping in the dashboard, and it carries three rules that are invisible from
 * the form: the three collection-valued fields travel together or not at all,
 * `deliveryDestination` can never be cleared, and both mappings are derived
 * from `selectedSections` alone so a deselected section is pruned.
 */

const stored: ReportSettings = {
  reportSettingId: "rs_1",
  companyId: "co_1",
  applicationId: "app_1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+911234567890",
  selectedSections: ["salesTrend", "topProducts"],
  sectionToolMapping: { salesTrend: "tool_sales", topProducts: "tool_products" },
  sectionFieldMapping: {
    salesTrend: { labelField: "data.month", valueField: "data.total" },
    topProducts: { nameField: "data.name", valueField: "data.revenue" }
  },
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z"
};

const withValues = (overrides: Partial<ReportSettingsFormValues> = {}): ReportSettingsFormValues => ({
  ...emptyReportSettingsValues(),
  ...overrides
});

describe("toFormValues", () => {
  it("reads each section's positional pair back under the form's uniform names", () => {
    const values = toFormValues(stored);

    expect(values.sections.salesTrend).toEqual({
      toolId: "tool_sales",
      firstField: "data.month",
      secondField: "data.total"
    });
    // topProducts is nameField/valueField in the DTO, first/second in the form.
    expect(values.sections.topProducts).toEqual({
      toolId: "tool_products",
      firstField: "data.name",
      secondField: "data.revenue"
    });
  });

  it("leaves unselected sections blank rather than undefined, so the inputs stay controlled", () => {
    expect(toFormValues(stored).sections.lowStockProducts).toEqual({
      toolId: "",
      firstField: "",
      secondField: ""
    });
  });

  it("renders an absent deliveryDestination as an empty box", () => {
    const { deliveryDestination, ...withoutDestination } = stored;

    void deliveryDestination;
    expect(toFormValues(withoutDestination).deliveryDestination).toBe("");
  });

  it("copies selectedSections rather than aliasing the stored array", () => {
    const values = toFormValues(stored);

    values.selectedSections.push("lowStockProducts");
    expect(stored.selectedSections).toEqual(["salesTrend", "topProducts"]);
  });
});

describe("the two mappings", () => {
  it("are built from selectedSections alone, so deselecting prunes the entries", () => {
    const values = toFormValues(stored);
    const deselected = { ...values, selectedSections: ["salesTrend" as const] };

    expect(buildSectionToolMapping(deselected)).toEqual({ salesTrend: "tool_sales" });
    expect(buildSectionFieldMapping(deselected)).toEqual({
      salesTrend: { labelField: "data.month", valueField: "data.total" }
    });
  });

  it("gives each section the field names its own DTO uses", () => {
    const values = withValues({
      selectedSections: ["categoryWiseSales", "lowStockProducts"],
      sections: {
        ...emptyReportSettingsValues().sections,
        categoryWiseSales: { toolId: "t1", firstField: "a", secondField: "b" },
        lowStockProducts: { toolId: "t2", firstField: "c", secondField: "d" }
      }
    });

    expect(buildSectionFieldMapping(values)).toEqual({
      categoryWiseSales: { labelField: "a", valueField: "b" },
      lowStockProducts: { nameField: "c", stockField: "d" }
    });
  });

  it("names each section's validation keys as the DTO does, so a message lands on its input", () => {
    expect(SECTION_LABELS.lowStockProducts.firstKey).toBe("nameField");
    expect(SECTION_LABELS.lowStockProducts.secondKey).toBe("stockField");
    expect(SECTION_LABELS.salesTrend.firstKey).toBe("labelField");
  });
});

describe("toCreateRequest", () => {
  it("orders the sections canonically whatever order they were ticked in", () => {
    const values = withValues({ selectedSections: ["lowStockProducts", "salesTrend"] });

    expect(toCreateRequest("app_1", values).selectedSections).toEqual(["salesTrend", "lowStockProducts"]);
  });

  it("omits deliveryDestination entirely when the box is empty", () => {
    // Sent as "" the backend answers with a format complaint; omitted it
    // answers "required", which is what the reader needs to read.
    expect(toCreateRequest("app_1", withValues())).not.toHaveProperty("deliveryDestination");
  });

  it("sends deliveryDestination when one was typed", () => {
    expect(toCreateRequest("app_1", withValues({ deliveryDestination: "+911234567890" }))).toMatchObject({
      deliveryDestination: "+911234567890"
    });
  });
});

describe("toUpdateRequest", () => {
  const initial = toFormValues(stored);

  it("sends nothing when nothing changed", () => {
    expect(toUpdateRequest(initial, initial)).toEqual({});
  });

  it("sends only the scalar that changed", () => {
    expect(toUpdateRequest({ ...initial, reportTime: "09:30" }, initial)).toEqual({ reportTime: "09:30" });
  });

  it("refuses to clear deliveryDestination, because the merge reads undefined as 'keep'", () => {
    expect(toUpdateRequest({ ...initial, deliveryDestination: "" }, initial)).toEqual({});
  });

  it("sends a changed deliveryDestination", () => {
    expect(toUpdateRequest({ ...initial, deliveryDestination: "+919999999999" }, initial)).toEqual({
      deliveryDestination: "+919999999999"
    });
  });

  it("sends all three collection fields together when the selection changes", () => {
    const body = toUpdateRequest({ ...initial, selectedSections: ["salesTrend"] }, initial);

    // The use case validates the *merged* document, so a new selection without
    // its mappings would be checked against the stored ones.
    expect(Object.keys(body).sort()).toEqual(["sectionFieldMapping", "sectionToolMapping", "selectedSections"]);
    expect(body.sectionToolMapping).toEqual({ salesTrend: "tool_sales" });
  });

  it("sends all three when only a field path changed, with the selection unchanged", () => {
    const edited: ReportSettingsFormValues = {
      ...initial,
      sections: {
        ...initial.sections,
        salesTrend: { ...initial.sections.salesTrend, secondField: "data.grandTotal" }
      }
    };

    const body = toUpdateRequest(edited, initial);

    expect(body.selectedSections).toEqual(["salesTrend", "topProducts"]);
    expect(body.sectionFieldMapping?.salesTrend).toEqual({ labelField: "data.month", valueField: "data.grandTotal" });
  });

  it("treats a reordered selection as no change — report generation tests membership, not order", () => {
    expect(toUpdateRequest({ ...initial, selectedSections: ["topProducts", "salesTrend"] }, initial)).toEqual({});
  });

  it("ignores an edit to a section that is not selected", () => {
    const edited: ReportSettingsFormValues = {
      ...initial,
      sections: {
        ...initial.sections,
        lowStockProducts: { toolId: "t_unused", firstField: "x", secondField: "y" }
      }
    };

    expect(toUpdateRequest(edited, initial)).toEqual({});
  });

  it("never sends isEnabled unless it moved", () => {
    expect(toUpdateRequest({ ...initial, isEnabled: false }, initial)).toEqual({ isEnabled: false });
  });
});
