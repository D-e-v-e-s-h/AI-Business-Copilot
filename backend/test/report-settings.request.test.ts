import assert from "node:assert/strict";
import test from "node:test";

import { createReportSettingsRequestSchema } from "../src/modules/report-settings/dto/create-report-settings.request.js";
import { updateReportSettingsRequestSchema } from "../src/modules/report-settings/dto/update-report-settings.request.js";

const validBody = {
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } }
};

test("create - accepts the architecture's example report settings document", () => {
  const result = createReportSettingsRequestSchema.safeParse({
    ...validBody,
    selectedSections: ["salesTrend", "categoryWiseSales", "topProducts", "lowStockProducts"],
    sectionToolMapping: {
      salesTrend: "tool-1",
      categoryWiseSales: "tool-2",
      topProducts: "tool-3",
      lowStockProducts: "tool-4"
    },
    sectionFieldMapping: {
      salesTrend: { labelField: "month", valueField: "total_sales" },
      categoryWiseSales: { labelField: "category", valueField: "amount" },
      topProducts: { nameField: "productName", valueField: "unitsSold" },
      lowStockProducts: { nameField: "sku", stockField: "quantity" }
    }
  });

  assert.equal(result.success, true);
});

test("create - accepts dotted field paths for nested responses", () => {
  const result = createReportSettingsRequestSchema.safeParse({
    ...validBody,
    sectionFieldMapping: { salesTrend: { labelField: "data.month", valueField: "data.total_sales" } }
  });

  assert.equal(result.success, true);
});

test("create - rejects a field path with an empty segment", () => {
  const result = createReportSettingsRequestSchema.safeParse({
    ...validBody,
    sectionFieldMapping: { salesTrend: { labelField: "data..month", valueField: "total" } }
  });

  assert.equal(result.success, false);
});

test("create - rejects a field path containing an array index", () => {
  const result = createReportSettingsRequestSchema.safeParse({
    ...validBody,
    sectionFieldMapping: { salesTrend: { labelField: "data[0].month", valueField: "total" } }
  });

  assert.equal(result.success, false);
});

test("create - rejects the wrong field names for a section's mapping shape", () => {
  const result = createReportSettingsRequestSchema.safeParse({
    ...validBody,
    selectedSections: ["topProducts"],
    sectionToolMapping: { topProducts: "tool-3" },
    // topProducts expects nameField/valueField, not labelField.
    sectionFieldMapping: { topProducts: { labelField: "productName", valueField: "unitsSold" } }
  });

  assert.equal(result.success, false);
});

test("create - rejects an unknown report section", () => {
  const result = createReportSettingsRequestSchema.safeParse({
    ...validBody,
    selectedSections: ["revenueForecast"]
  });

  assert.equal(result.success, false);
});

test("create - rejects duplicate selected sections", () => {
  const result = createReportSettingsRequestSchema.safeParse({
    ...validBody,
    selectedSections: ["salesTrend", "salesTrend"]
  });

  assert.equal(result.success, false);
});

test("create - rejects an invalid reportTime", () => {
  for (const reportTime of ["8:00", "24:00", "08:60", "0800", "08:00:00", ""]) {
    const result = createReportSettingsRequestSchema.safeParse({ ...validBody, reportTime });

    assert.equal(result.success, false, `expected "${reportTime}" to be rejected`);
  }
});

test("create - accepts valid IANA timezones and rejects invalid ones", () => {
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, timezone: "UTC" }).success, true);
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, timezone: "America/New_York" }).success, true);
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, timezone: "Mars/Olympus" }).success, false);
});

test("create - rejects a delivery channel or frequency the architecture does not define", () => {
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, deliveryChannel: "EMAIL" }).success, false);
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, reportFrequency: "WEEKLY" }).success, false);
});

test("create - rejects unknown top-level fields and unknown mapping fields", () => {
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, companyId: "company-1" }).success, false);
  assert.equal(
    createReportSettingsRequestSchema.safeParse({
      ...validBody,
      sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total", extra: "x" } }
    }).success,
    false
  );
});

test("create - requires applicationId", () => {
  const { applicationId: _omitted, ...withoutApplication } = validBody;

  assert.equal(createReportSettingsRequestSchema.safeParse(withoutApplication).success, false);
});

test("update - accepts a single-field partial update", () => {
  const result = updateReportSettingsRequestSchema.safeParse({ isEnabled: false });

  assert.equal(result.success, true);
});

test("update - accepts replacing only the field mapping", () => {
  const result = updateReportSettingsRequestSchema.safeParse({
    sectionFieldMapping: { categoryWiseSales: { labelField: "cat", valueField: "amt" } }
  });

  assert.equal(result.success, true);
});

test("update - rejects an empty payload", () => {
  assert.equal(updateReportSettingsRequestSchema.safeParse({}).success, false);
});

test("update - rejects changing applicationId or companyId", () => {
  assert.equal(updateReportSettingsRequestSchema.safeParse({ applicationId: "app-2" }).success, false);
  assert.equal(updateReportSettingsRequestSchema.safeParse({ companyId: "company-2" }).success, false);
});

// --------------------------------------------------------------------------
// Milestone 26 — deliveryDestination
// --------------------------------------------------------------------------

test("create - requires deliveryDestination when deliveryChannel is WHATSAPP", () => {
  const { deliveryDestination, ...withoutDestination } = validBody;
  const result = createReportSettingsRequestSchema.safeParse(withoutDestination);

  assert.equal(result.success, false);
  assert(!result.success);

  // The issue is reported on the field the client would have to add, not on the
  // object as a whole, so validateRequest's `{ field: message }` envelope names
  // something actionable.
  assert.deepEqual(result.error.issues[0]!.path, ["deliveryDestination"]);
});

test("create - rejects a destination that is not a bare E.164 number", () => {
  for (const destination of ["9876543210", "+91 98765 43210", "whatsapp:+919876543210", "+919876543210,+14155550123"]) {
    const result = createReportSettingsRequestSchema.safeParse({ ...validBody, deliveryDestination: destination });

    assert.equal(result.success, false, `${destination} should be rejected`);
  }
});

test("create - accepts the architecture's example destination shape", () => {
  // Architecture_Design.excalidraw's report_settings example carries a masked
  // Indian number; the shape is "+" then digits.
  assert.equal(
    createReportSettingsRequestSchema.safeParse({ ...validBody, deliveryDestination: "+919876543210" }).success,
    true
  );
});

test("create - rejects an empty destination rather than storing one", () => {
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, deliveryDestination: "" }).success, false);
  assert.equal(createReportSettingsRequestSchema.safeParse({ ...validBody, deliveryDestination: "   " }).success, false);
});

test("create - rejects an unreasonably long destination before it reaches the domain rule", () => {
  assert.equal(
    createReportSettingsRequestSchema.safeParse({ ...validBody, deliveryDestination: `+${"9".repeat(80)}` }).success,
    false
  );
});

test("update - accepts a destination on its own", () => {
  const result = updateReportSettingsRequestSchema.safeParse({ deliveryDestination: "+14155550123" });

  assert.equal(result.success, true);
});

test("update - rejects a malformed destination", () => {
  assert.equal(updateReportSettingsRequestSchema.safeParse({ deliveryDestination: "0123" }).success, false);
});

test("update - rejects clearing the destination, which is what the architecture forbids", () => {
  // `deliveryDestination is required when deliveryChannel = WHATSAPP`, so there
  // is deliberately no null/empty spelling that removes it.
  assert.equal(updateReportSettingsRequestSchema.safeParse({ deliveryDestination: null }).success, false);
  assert.equal(updateReportSettingsRequestSchema.safeParse({ deliveryDestination: "" }).success, false);
});

test("update - a body containing only a destination still satisfies the at-least-one-field rule", () => {
  const result = updateReportSettingsRequestSchema.safeParse({ deliveryDestination: "+14155550123" });

  assert.equal(result.success, true);
  assert(result.success);
  assert.deepEqual(Object.keys(result.data), ["deliveryDestination"]);
});
