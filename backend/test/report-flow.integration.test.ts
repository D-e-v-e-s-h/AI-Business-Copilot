import assert from "node:assert/strict";
import test from "node:test";

import { buildReportStack } from "./helpers/report-stack.js";

/**
 * Milestone 17 — Report flow across every real module boundary:
 *
 *   GenerateReportUseCase → GetReportSettingsUseCase (M15, Firestore)
 *     → sectionToolMapping → GetToolByIdUseCase (M10, Redis registry)
 *     → ExecuteToolUseCase (M14) → HttpToolExecutor → Main Application API
 *     → sectionFieldMapping → normalization
 *     → Chart.js/chartjs-node-canvas → PDFKit
 *     → SaveAnalyticsSnapshotUseCase (M13, Firestore)
 *     → read back through the M13 read use cases
 *
 * Real charts and a real PDF are rendered, and the analytics snapshot is
 * written and then read through the same use cases the REST API uses — which is
 * the boundary (D) nothing previously covered. Only the narrator is stood in
 * for, because it is the OpenAI call. The stack itself is built by
 * helpers/report-stack.ts, which the scheduled-report-flow test reuses.
 */

const generated = <T extends { status: string }>(result: T): Extract<T, { status: "GENERATED" }> => {
  assert.equal(result.status, "GENERATED");

  return result as Extract<T, { status: "GENERATED" }>;
};

test("full pipeline: tools → normalization → real charts → real PDF → analytics snapshot", async () => {
  const { generateReport, customerApi, narrator: reportNarrator } = await buildReportStack();

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    // Each mapped section executed exactly one tool against the customer API.
    assert.equal(customerApi.received.length, 4);
    assert.deepEqual(
      customerApi.received.map((request) => request.url).sort(),
      ["/api/products/low-stock", "/api/products/top", "/api/sales/by-category", "/api/sales/trend"]
    );

    // Normalization applied sectionFieldMapping, including the nested path.
    assert.deepEqual(result.sections.salesTrend, {
      status: "AVAILABLE",
      rows: [
        { label: "January", value: 1000 },
        { label: "February", value: 1500 }
      ]
    });
    assert.deepEqual(result.sections.categoryWiseSales, {
      status: "AVAILABLE",
      rows: [
        { label: "Electronics", value: 5000 },
        { label: "Books", value: 1200 }
      ]
    });

    // A real PDF was produced.
    assert.ok(Buffer.isBuffer(result.pdf));
    assert.equal(result.pdf.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.ok(result.pdf.length > 1000);

    // The narrator saw only normalized rows — never tool ids, endpoints or credentials.
    const narrativeInput = JSON.stringify(reportNarrator.inputs[0]);
    assert.equal(narrativeInput.includes("tool-"), false);
    assert.equal(narrativeInput.includes("/sales/trend"), false);
    assert.equal(narrativeInput.includes("super-secret-integration-token"), false);

    assert.equal(result.businessSummary, "Sales increased compared to the previous period.");
  } finally {
    await customerApi.stop();
  }
});

test("Top 5 Products is ranked here: highest five by value, descending, from an unsorted API response", async () => {
  const { generateReport, customerApi } = await buildReportStack();

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    assert.equal(result.sections.topProducts.status, "AVAILABLE");
    assert.deepEqual(result.sections.topProducts.status === "AVAILABLE" ? result.sections.topProducts.rows : [], [
      { name: "Sprocket", value: 400 },
      { name: "Flange", value: 310 },
      { name: "Cog", value: 250 },
      { name: "Widget", value: 120 },
      { name: "Gadget", value: 90 }
    ]);
  } finally {
    await customerApi.stop();
  }
});

test("the analytics snapshot is written and readable through the M13 read use cases", async () => {
  const { generateReport, customerApi, analytics } = await buildReportStack();

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    // Read back exactly as GET /api/analytics/:analyticsId would.
    const byId = await analytics.get.execute("company-1", result.analytics.analyticsId);
    assert.equal(byId.analyticsId, result.analytics.analyticsId);
    assert.equal(byId.date, "2026-08-23");
    assert.equal(byId.applicationId, "app-1");
    assert.equal(byId.aiSummary, "Sales increased compared to the previous period.");

    // ...and as GET /api/analytics/application/:applicationId.
    const forApplication = await analytics.listForApplication.execute({
      companyId: "company-1",
      applicationId: "app-1",
      limit: 20
    });
    assert.equal(forApplication.length, 1);
    assert.equal(forApplication[0].analyticsId, result.analytics.analyticsId);

    // ...and as GET /api/analytics.
    const listed = await analytics.list.execute({ companyId: "company-1", page: 1, limit: 20 });
    assert.equal(listed.total, 1);
  } finally {
    await customerApi.stop();
  }
});

test("snapshot metrics are scalar roll-ups matching the normalized data", async () => {
  const { generateReport, customerApi, analytics } = await buildReportStack();

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    const stored = await analytics.get.execute("company-1", result.analytics.analyticsId);
    const byKey = new Map(stored.metrics.map((metric) => [metric.key, metric.value]));

    assert.equal(byKey.get("salesTrend.total"), 2500, "sum of 1000 + 1500");
    assert.equal(byKey.get("categoryWiseSales.total"), 6200, "sum of 5000 + 1200");
    assert.equal(byKey.get("topProducts.count"), 5, "count, capped at the Top 5 limit");
    assert.equal(byKey.get("lowStockProducts.count"), 2, "count");

    for (const metric of stored.metrics) {
      assert.equal(typeof metric.value, "number", "the frozen metrics shape stores scalars only");
    }
  } finally {
    await customerApi.stop();
  }
});

test("regenerating the same application + date updates one snapshot instead of creating a duplicate", async () => {
  const { generateReport, customerApi, analytics, firestore } = await buildReportStack();

  try {
    const first = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );
    const second = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    assert.equal(second.analytics.analyticsId, first.analytics.analyticsId);
    assert.equal(second.analytics.createdAt, first.analytics.createdAt);
    assert.equal(firestore.count("analytics"), 1);

    // The read API must not return the same date twice.
    const forApplication = await analytics.listForApplication.execute({
      companyId: "company-1",
      applicationId: "app-1",
      limit: 20
    });
    assert.equal(forApplication.length, 1);

    // A different date is a different document.
    await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-24" });
    assert.equal(firestore.count("analytics"), 2);
  } finally {
    await customerApi.stop();
  }
});

test("a snapshot written by one company is invisible to another", async () => {
  const { generateReport, customerApi, analytics } = await buildReportStack();

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    await assert.rejects(
      () => analytics.get.execute("company-2", result.analytics.analyticsId),
      (error: unknown) => {
        assert.equal((error as { statusCode?: number }).statusCode, 404);
        return true;
      }
    );

    const foreign = await analytics.listForApplication.execute({
      companyId: "company-2",
      applicationId: "app-1",
      limit: 20
    });
    assert.deepEqual(foreign, []);
  } finally {
    await customerApi.stop();
  }
});

test("an unselected or unmapped section is 'No data available' and executes no tool", async () => {
  const { generateReport, customerApi } = await buildReportStack({
    settings: {
      selectedSections: ["salesTrend", "topProducts"],
      sectionToolMapping: { salesTrend: "tool-sales" }
    }
  });

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    assert.equal(result.sections.salesTrend.status, "AVAILABLE");
    // Selected but unmapped.
    assert.equal(result.sections.topProducts.status, "UNAVAILABLE");
    // Not selected at all.
    assert.equal(result.sections.categoryWiseSales.status, "UNAVAILABLE");
    assert.equal(result.sections.lowStockProducts.status, "UNAVAILABLE");

    assert.equal(customerApi.received.length, 1, "only the mapped, selected section may call out");
    assert.equal(customerApi.received[0].url, "/api/sales/trend");
  } finally {
    await customerApi.stop();
  }
});

test("a section mapped to another application's tool is unavailable and never executed", async () => {
  // The tools exist, but they belong to app-2 while the settings are for app-1.
  const { generateReport, customerApi } = await buildReportStack({ toolOwner: "app-2" });

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    for (const section of Object.values(result.sections)) {
      assert.equal(section.status, "UNAVAILABLE");
    }
    assert.equal(customerApi.received.length, 0, "a cross-application tool must never be called");
  } finally {
    await customerApi.stop();
  }
});

test("one unreachable tool degrades only its own section; the rest of the report is still produced", async () => {
  const { generateReport, customerApi } = await buildReportStack({
    responses: { "/products/low-stock": { status: 404, body: { error: "gone" } } }
  });

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    assert.equal(result.sections.lowStockProducts.status, "UNAVAILABLE");
    assert.equal(result.sections.salesTrend.status, "AVAILABLE");
    assert.equal(result.sections.categoryWiseSales.status, "AVAILABLE");
    assert.equal(result.sections.topProducts.status, "AVAILABLE");
    assert.equal(result.pdf.subarray(0, 5).toString("latin1"), "%PDF-");
  } finally {
    await customerApi.stop();
  }
});

test("an unnormalizable response fails its whole section rather than charting partial data", async () => {
  const { generateReport, customerApi, analytics } = await buildReportStack({
    responses: {
      "/sales/trend": {
        status: 200,
        body: [
          { month: "January", total_sales: 1000 },
          // The mapped value field is missing on this row.
          { month: "February" }
        ]
      }
    }
  });

  try {
    const result = generated(
      await generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" })
    );

    assert.equal(result.sections.salesTrend.status, "UNAVAILABLE");
    assert.equal(result.sections.categoryWiseSales.status, "AVAILABLE");

    // A section that could not be normalized is omitted from the roll-ups
    // rather than recorded as a misleading zero.
    const stored = await analytics.get.execute("company-1", result.analytics.analyticsId);
    assert.equal(
      stored.metrics.some((metric) => metric.key.startsWith("salesTrend")),
      false
    );
  } finally {
    await customerApi.stop();
  }
});

test("a disabled report is skipped before any tool call or snapshot write", async () => {
  const { generateReport, customerApi, firestore } = await buildReportStack({ settings: { isEnabled: false } });

  try {
    const result = await generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-23"
    });

    assert.equal(result.status, "SKIPPED");
    assert.equal(customerApi.received.length, 0);
    assert.equal(firestore.count("analytics"), 0);
  } finally {
    await customerApi.stop();
  }
});

test("another company cannot generate a report for this application", async () => {
  const { generateReport, customerApi, firestore } = await buildReportStack();

  try {
    await assert.rejects(
      () => generateReport.execute({ companyId: "company-2", applicationId: "app-1", date: "2026-08-23" }),
      (error: unknown) => {
        assert.equal((error as { statusCode?: number }).statusCode, 404);
        return true;
      }
    );

    assert.equal(customerApi.received.length, 0);
    assert.equal(firestore.count("analytics"), 0);
  } finally {
    await customerApi.stop();
  }
});
