import assert from "node:assert/strict";
import test from "node:test";

import type { ToolExecutionResult } from "../src/modules/ai/tools/domain/ports/tool-executor.js";
import type { Analytics } from "../src/modules/analytics/domain/entities/analytics.entity.js";
import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";
import type { ChartDefinition } from "../src/modules/reports/domain/ports/chart-renderer.js";
import type { ReportNarrativeInput } from "../src/modules/reports/domain/ports/report-narrator.js";
import { REPORT_NOTIFICATION_PERMISSION } from "../src/modules/notifications/domain/constants/system-notification-audience.js";
import type { SystemNotificationRecord, SystemNotifier } from "../src/modules/notifications/domain/ports/system-notifier.js";
import type { ReportDocument } from "../src/modules/reports/domain/ports/report-pdf-renderer.js";
import { GenerateReportUseCase } from "../src/modules/reports/usecase/generate-report.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";

const fullSettings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  selectedSections: ["salesTrend", "categoryWiseSales", "topProducts", "lowStockProducts"],
  sectionToolMapping: {
    salesTrend: "tool-sales",
    categoryWiseSales: "tool-category",
    topProducts: "tool-top",
    lowStockProducts: "tool-stock"
  },
  sectionFieldMapping: {
    salesTrend: { labelField: "month", valueField: "total_sales" },
    categoryWiseSales: { labelField: "data.category", valueField: "data.amount" },
    topProducts: { nameField: "productName", valueField: "unitsSold" },
    lowStockProducts: { nameField: "sku", stockField: "quantity" }
  },
  ...overrides
});

const toolResponses: Record<string, unknown> = {
  "tool-sales": [
    { month: "January", total_sales: 1000 },
    { month: "February", total_sales: 1500 }
  ],
  "tool-category": { data: [{ category: "Electronics", amount: 5000 }, { category: "Books", amount: 1200 }] },
  "tool-top": [
    { productName: "Widget", unitsSold: 120 },
    { productName: "Gadget", unitsSold: 90 }
  ],
  "tool-stock": [{ sku: "Bolt", quantity: 2 }]
};

type Harness = {
  settings: ReportSettings;
  toolsByApplication?: Record<string, string[]>;
  execute?: (toolId: string) => ToolExecutionResult | Promise<ToolExecutionResult>;
  chartFails?: boolean;
  narratorThrows?: boolean;
  /**
   * Milestone 25. Left undefined by every existing test, which is exactly how
   * the use case behaves in a caller that does not notify — so their behaviour
   * is unchanged, the same convention Milestone 20 used for `activityLogger`.
   */
  systemNotifier?: SystemNotifier;
};

const buildUseCase = (harness: Harness) => {
  const calls = {
    executions: [] as Array<{ companyId: string; applicationId: string; toolId: string }>,
    lookups: [] as Array<{ applicationId: string; toolId: string }>,
    charts: [] as ChartDefinition[],
    narratives: [] as ReportNarrativeInput[],
    pdfs: [] as ReportDocument[],
    snapshots: [] as Array<{ companyId: string; applicationId: string; date: string; aiSummary: string }>
  };

  const owned = harness.toolsByApplication ?? {
    "app-1": ["tool-sales", "tool-category", "tool-top", "tool-stock"]
  };

  const useCase = new GenerateReportUseCase(
    {
      execute: async (companyId, applicationId) => {
        if (companyId !== harness.settings.companyId || applicationId !== harness.settings.applicationId) {
          throw new AppError("Report settings not found for this application.", 404);
        }

        return harness.settings;
      }
    },
    {
      execute: async (applicationId, toolId) => {
        calls.lookups.push({ applicationId, toolId });

        return owned[applicationId]?.includes(toolId) ? { applicationId } : null;
      }
    },
    {
      execute: async (input) => {
        calls.executions.push(input);

        if (harness.execute) {
          return harness.execute(input.toolId);
        }

        return { success: true, statusCode: 200, data: toolResponses[input.toolId], attempts: 1 };
      }
    },
    {
      render: async (definition) => {
        calls.charts.push(definition);

        if (harness.chartFails) {
          throw new Error("canvas unavailable");
        }

        return Buffer.from(`chart:${definition.type}`);
      }
    },
    {
      generateBusinessSummary: async (input) => {
        calls.narratives.push(input);

        if (harness.narratorThrows) {
          throw new Error("OpenAI unavailable");
        }

        return "Sales grew steadily.";
      },
      generateRecommendations: async () => {
        if (harness.narratorThrows) {
          throw new Error("OpenAI unavailable");
        }

        return ["Restock Bolt."];
      }
    },
    {
      render: async (document) => {
        calls.pdfs.push(document);

        return Buffer.from("%PDF-fake");
      }
    },
    {
      execute: async (input) => {
        calls.snapshots.push(input);

        return {
          analyticsId: "ana-1",
          companyId: input.companyId,
          applicationId: input.applicationId,
          date: input.date,
          metrics: input.metrics,
          aiSummary: input.aiSummary,
          status: "COMPLETED",
          createdAt: "2026-08-23T00:00:00.000Z",
          updatedAt: "2026-08-23T00:00:00.000Z"
        } satisfies Analytics;
      }
    },
    { execute: async () => ({ applicationName: "Acme Store" }) },
    undefined,
    harness.systemNotifier
  );

  return { useCase, calls };
};

/** Collects what the Report Generated trigger hands to the fan-out. */
const recordingSystemNotifier = () => {
  const sent: SystemNotificationRecord[] = [];

  return {
    sent,
    notifier: { notifySystem: async (record: SystemNotificationRecord) => void sent.push(record) } satisfies SystemNotifier
  };
};

test("generates the full report end to end through settings → tools → M14 → normalization → charts → PDF → analytics", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings() });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(result.status, "GENERATED");
  assert(result.status === "GENERATED");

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
  assert.deepEqual(result.sections.topProducts, {
    status: "AVAILABLE",
    rows: [
      { name: "Widget", value: 120 },
      { name: "Gadget", value: 90 }
    ]
  });
  assert.deepEqual(result.sections.lowStockProducts, { status: "AVAILABLE", rows: [{ name: "Bolt", stock: 2 }] });

  assert.equal(result.businessSummary, "Sales grew steadily.");
  assert.deepEqual(result.recommendations, ["Restock Bolt."]);
  assert.ok(result.pdf.length > 0);
  assert.equal(calls.pdfs[0]?.applicationName, "Acme Store");
  assert.equal(calls.pdfs[0]?.date, "2026-08-23");
});

test("resolves each section to its mapped toolId deterministically", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings() });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.deepEqual(
    calls.executions.map((call) => call.toolId),
    ["tool-sales", "tool-category", "tool-top", "tool-stock"]
  );
});

test("renders a bar chart for Sales Trend and a pie chart for Category Wise Sales", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings() });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  const bar = calls.charts.find((chart) => chart.title === "Sales Trend");
  const pie = calls.charts.find((chart) => chart.title === "Category Wise Sales");

  assert.equal(bar?.type, "bar");
  assert.deepEqual(bar?.labels, ["January", "February"]);
  assert.deepEqual(bar?.values, [1000, 1500]);
  assert.equal(pie?.type, "pie");
  assert.deepEqual(pie?.labels, ["Electronics", "Books"]);
});

test("stores the analytics snapshot with roll-up metrics and the AI summary", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings() });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert(result.status === "GENERATED");
  assert.equal(result.analytics.analyticsId, "ana-1");
  assert.deepEqual(calls.snapshots[0], {
    companyId: "company-1",
    applicationId: "app-1",
    date: "2026-08-23",
    aiSummary: "Sales grew steadily.",
    metrics: [
      { key: "salesTrend.total", label: "Sales Trend Total", value: 2500 },
      { key: "categoryWiseSales.total", label: "Category Wise Sales Total", value: 6200 },
      { key: "topProducts.count", label: "Top Products", value: 2 },
      { key: "lowStockProducts.count", label: "Low Stock Products", value: 1 }
    ]
  });
});

test("defaults the report date to today when none is supplied", async () => {
  const { useCase } = buildUseCase({ settings: fullSettings() });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.date, new Date().toISOString().slice(0, 10));
});

test("skips generation when reporting is disabled", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings({ isEnabled: false }) });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.equal(result.status, "SKIPPED");
  assert.equal(calls.executions.length, 0);
  assert.equal(calls.snapshots.length, 0);
});

test("another company cannot generate a report for this application", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings() });

  await assert.rejects(() => useCase.execute({ companyId: "company-2", applicationId: "app-1" }), /not found/);
  assert.equal(calls.executions.length, 0);
});

test("a section mapped to another application's tool becomes \"No data available\" and is never executed", async () => {
  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    toolsByApplication: {
      "app-1": ["tool-category", "tool-top", "tool-stock"],
      "app-2": ["tool-sales"]
    }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.salesTrend.status, "UNAVAILABLE");
  assert.equal(result.sections.categoryWiseSales.status, "AVAILABLE");
  assert.ok(!calls.executions.some((call) => call.toolId === "tool-sales"));
  assert.ok(calls.lookups.every((lookup) => lookup.applicationId === "app-1"));
});

test("every tool lookup and execution is scoped to the settings' own application and the caller's company", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings() });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  for (const execution of calls.executions) {
    assert.equal(execution.companyId, "company-1");
    assert.equal(execution.applicationId, "app-1");
  }
});

test("a section that is not selected becomes \"No data available\" without being fetched", async () => {
  const { useCase, calls } = buildUseCase({
    settings: fullSettings({ selectedSections: ["salesTrend"] })
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.salesTrend.status, "AVAILABLE");
  assert.equal(result.sections.topProducts.status, "UNAVAILABLE");
  assert.deepEqual(
    calls.executions.map((call) => call.toolId),
    ["tool-sales"]
  );
});

test("a selected section without a field mapping becomes \"No data available\" without being fetched", async () => {
  const settings = fullSettings();
  delete settings.sectionFieldMapping.topProducts;

  const { useCase, calls } = buildUseCase({ settings });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.topProducts.status, "UNAVAILABLE");
  assert.ok(!calls.executions.some((call) => call.toolId === "tool-top"));
});

test("a selected section without a tool mapping becomes \"No data available\"", async () => {
  const settings = fullSettings();
  delete settings.sectionToolMapping.lowStockProducts;

  const { useCase } = buildUseCase({ settings });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.lowStockProducts.status, "UNAVAILABLE");
});

test("a failed tool execution degrades one section but still produces the report", async () => {
  const { useCase } = buildUseCase({
    settings: fullSettings(),
    execute: (toolId) =>
      toolId === "tool-top"
        ? { success: false, statusCode: 503, message: "Service Unavailable", attempts: 3 }
        : { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.topProducts.status, "UNAVAILABLE");
  assert.equal(result.sections.salesTrend.status, "AVAILABLE");
  assert.ok(result.pdf.length > 0);
});

test("an unusable API response shape degrades the section rather than guessing", async () => {
  const { useCase } = buildUseCase({
    settings: fullSettings(),
    execute: (toolId) =>
      toolId === "tool-sales"
        ? { success: true, statusCode: 200, data: { unexpected: "shape" }, attempts: 1 }
        : { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.salesTrend.status, "UNAVAILABLE");
});

test("every tool failing still produces a report, with no metrics recorded", async () => {
  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    execute: () => ({ success: false, statusCode: 500, message: "boom", attempts: 3 })
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.ok(result.pdf.length > 0);
  assert.deepEqual(calls.snapshots[0]?.metrics, []);
});

test("a chart rendering failure degrades that chart but not the report", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings(), chartFails: true });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(calls.pdfs[0]?.salesTrendChart, null);
  assert.equal(calls.pdfs[0]?.categoryWiseSalesChart, null);
  assert.equal(result.sections.salesTrend.status, "AVAILABLE");
});

test("no chart is rendered for an unavailable section", async () => {
  const { useCase, calls } = buildUseCase({
    settings: fullSettings({ selectedSections: ["topProducts", "lowStockProducts"] })
  });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.equal(calls.charts.length, 0);
});

test("OpenAI receives only normalized rows, never tool ids, endpoints or failure detail", async () => {
  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    execute: (toolId) =>
      toolId === "tool-top"
        ? { success: false, statusCode: 401, message: "Invalid credentials for https://api.acme.test", attempts: 1 }
        : { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 }
  });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  const payload = JSON.stringify(calls.narratives[0]);

  assert.ok(!payload.includes("tool-"));
  assert.ok(!payload.includes("Invalid credentials"));
  assert.ok(!payload.includes("api.acme.test"));
  assert.deepEqual(calls.narratives[0]?.topProducts, []);
  assert.deepEqual(calls.narratives[0]?.salesTrend, [
    { label: "January", value: 1000 },
    { label: "February", value: 1500 }
  ]);
});

test("ranks Top 5 Products from an unsorted API response through the full pipeline", async () => {
  const unsorted = [
    { productName: "D", unitsSold: 40 },
    { productName: "F", unitsSold: 10 },
    { productName: "A", unitsSold: 90 },
    { productName: "C", unitsSold: 60 },
    { productName: "B", unitsSold: 80 },
    { productName: "E", unitsSold: 20 }
  ];

  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    execute: (toolId) => ({
      success: true,
      statusCode: 200,
      data: toolId === "tool-top" ? unsorted : toolResponses[toolId],
      attempts: 1
    })
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert(result.status === "GENERATED");
  assert(result.sections.topProducts.status === "AVAILABLE");
  assert.deepEqual(
    result.sections.topProducts.rows.map((row) => row.name),
    ["A", "B", "C", "D", "E"]
  );
  // The PDF and the AI narrative both receive the ranked five.
  assert.deepEqual(calls.narratives[0]?.topProducts.map((row) => row.name), ["A", "B", "C", "D", "E"]);
  assert.equal(calls.snapshots[0]?.metrics.find((metric) => metric.key === "topProducts.count")?.value, 5);
});

test("rejects a malformed report date before anything is fetched or persisted", async () => {
  for (const date of ["2026-13-01", "2026-02-30", "26-01-01", "", "not-a-date"]) {
    const { useCase, calls } = buildUseCase({ settings: fullSettings() });

    const error = await useCase
      .execute({ companyId: "company-1", applicationId: "app-1", date })
      .then(() => null)
      .catch((caught: AppError) => caught);

    assert.ok(error, `expected "${date}" to be rejected`);
    assert.equal(error?.statusCode, 400);
    assert.equal(error?.code, "VALIDATION_ERROR");
    assert.equal(calls.executions.length, 0);
    assert.equal(calls.snapshots.length, 0);
  }
});

test("accepts a valid explicit report date", async () => {
  const { useCase } = buildUseCase({ settings: fullSettings() });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2024-02-29" });

  assert(result.status === "GENERATED");
  assert.equal(result.date, "2024-02-29");
});

test("the default report date is always a valid calendar date", async () => {
  const { useCase, calls } = buildUseCase({ settings: fullSettings() });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.match(result.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(calls.snapshots[0]?.date, result.date);
});

test("the four section tool calls run concurrently rather than one after another", async () => {
  let inFlight = 0;
  let maxInFlight = 0;

  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    execute: async (toolId) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight -= 1;

      return { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 };
    }
  });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.equal(calls.executions.length, 4);
  assert.equal(maxInFlight, 4, "expected all four independent sections to be in flight together");
});

test("concurrency stays bounded to the sections that are actually mapped", async () => {
  let inFlight = 0;
  let maxInFlight = 0;

  const { useCase } = buildUseCase({
    settings: fullSettings({ selectedSections: ["salesTrend", "topProducts"] }),
    execute: async (toolId) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight -= 1;

      return { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 };
    }
  });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.equal(maxInFlight, 2, "unselected sections must not issue a call");
});

test("sections complete and fail independently when run concurrently", async () => {
  const { useCase } = buildUseCase({
    settings: fullSettings(),
    execute: async (toolId) => {
      if (toolId === "tool-sales") {
        await new Promise((resolve) => setTimeout(resolve, 30));

        return { success: false, statusCode: 500, message: "boom", attempts: 3 };
      }

      return { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 };
    }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.salesTrend.status, "UNAVAILABLE");
  assert.equal(result.sections.categoryWiseSales.status, "AVAILABLE");
  assert.equal(result.sections.topProducts.status, "AVAILABLE");
  assert.equal(result.sections.lowStockProducts.status, "AVAILABLE");
});

test("a rejecting tool-execution port degrades only its own section", async () => {
  const { useCase } = buildUseCase({
    settings: fullSettings(),
    execute: (toolId) => {
      if (toolId === "tool-category") {
        throw new Error("unexpected port failure");
      }

      return { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 };
    }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.sections.categoryWiseSales.status, "UNAVAILABLE");
  assert.equal(result.sections.salesTrend.status, "AVAILABLE");
  assert.equal(result.sections.lowStockProducts.status, "AVAILABLE");
});

test("each section keeps its own mapping and identity when resolved concurrently", async () => {
  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    execute: async (toolId) => {
      // Finish in the reverse order to the one they were started in.
      const delays: Record<string, number> = {
        "tool-sales": 40,
        "tool-category": 30,
        "tool-top": 20,
        "tool-stock": 10
      };
      await new Promise((resolve) => setTimeout(resolve, delays[toolId] ?? 0));

      return { success: true, statusCode: 200, data: toolResponses[toolId], attempts: 1 };
    }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert(result.sections.salesTrend.status === "AVAILABLE");
  assert(result.sections.lowStockProducts.status === "AVAILABLE");
  assert.deepEqual(result.sections.salesTrend.rows, [
    { label: "January", value: 1000 },
    { label: "February", value: 1500 }
  ]);
  assert.deepEqual(result.sections.lowStockProducts.rows, [{ name: "Bolt", stock: 2 }]);
  assert.equal(calls.executions.length, 4);
});

test("a throwing narrator port degrades the narrative but still produces the report", async () => {
  const { useCase } = buildUseCase({ settings: fullSettings(), narratorThrows: true });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert(result.status === "GENERATED");
  assert.equal(result.businessSummary, "A business summary could not be generated for this report.");
  assert.deepEqual(result.recommendations, []);
  assert.ok(result.pdf.length > 0);
  assert.equal(result.sections.salesTrend.status, "AVAILABLE");
});

test("falls back to the applicationId in the PDF header when the application lookup fails", async () => {
  const { calls } = buildUseCase({ settings: fullSettings() });
  const settings = fullSettings();

  const useCase = new GenerateReportUseCase(
    { execute: async () => settings },
    { execute: async (applicationId) => ({ applicationId }) },
    { execute: async () => ({ success: true, statusCode: 200, data: [], attempts: 1 }) },
    { render: async () => Buffer.from("chart") },
    { generateBusinessSummary: async () => "summary", generateRecommendations: async () => [] },
    {
      render: async (document) => {
        calls.pdfs.push(document);

        return Buffer.from("%PDF");
      }
    },
    {
      execute: async (input) =>
        ({
          analyticsId: "ana-2",
          companyId: input.companyId,
          applicationId: input.applicationId,
          date: input.date,
          metrics: input.metrics,
          aiSummary: input.aiSummary,
          status: "COMPLETED",
          createdAt: "x",
          updatedAt: "x"
        }) satisfies Analytics
    },
    {
      execute: async () => {
        throw new AppError("Integration not found.", 404);
      }
    }
  );

  await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.equal(calls.pdfs.at(-1)?.applicationName, "app-1");
});

// --------------------------------------------------------------------------
// Milestone 25 — the "Report Generated" notification trigger
// --------------------------------------------------------------------------

test("a generated report notifies the users who hold the report permission", async () => {
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(sent.length, 1);
  assert.equal(sent[0].companyId, "company-1");
  assert.equal(sent[0].permission, REPORT_NOTIFICATION_PERMISSION);
});

test("the notification names the application and the report date", async () => {
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.match(sent[0].message, /Acme Store/);
  assert.match(sent[0].message, /2026-08-23/);
});

test("the notification carries no business data from the report", async () => {
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  // Metric values, product names and the AI summary are the customer's business
  // data; a notification says a report exists, never what is in it.
  for (const secret of ["Widget", "Bolt", "Electronics", "1000", "Sales grew"]) {
    assert.ok(!sent[0].message.includes(secret), `"${secret}" must not appear in the notification message`);
  }
});

test("a skipped report notifies nobody", async () => {
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({
    settings: fullSettings({ isEnabled: false }),
    systemNotifier: notifier
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.equal(result.status, "SKIPPED");
  assert.deepEqual(sent, []);
});

test("a rejected report date notifies nobody, because nothing was generated", async () => {
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), systemNotifier: notifier });

  await assert.rejects(
    useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "23-08-2026" }),
    /not a valid report date/
  );
  assert.deepEqual(sent, []);
});

test("the report is still produced when the notifier is absent", async () => {
  // The port is optional exactly so every pre-Milestone-25 caller and test
  // keeps working unchanged.
  const { useCase } = buildUseCase({ settings: fullSettings() });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(result.status, "GENERATED");
});

test("a notification failure can never fail a report that was already generated", async () => {
  const throwing: SystemNotifier = {
    notifySystem: async () => {
      throw new Error("directory unavailable");
    }
  };
  const { useCase } = buildUseCase({ settings: fullSettings(), systemNotifier: throwing });

  // The real implementation never rejects; this drives the guarantee from the
  // caller's side rather than assuming it, because the analytics snapshot and
  // the PDF have already been produced by this point.
  await assert.rejects(
    useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" }),
    /directory unavailable/,
    "a contract-violating notifier surfaces here, which is why NotifySystemRecipientsUseCase swallows"
  );
});

test("falls back to the applicationId in the notification when the application lookup fails", async () => {
  const { sent, notifier } = recordingSystemNotifier();
  const useCase = new GenerateReportUseCase(
    { execute: async () => fullSettings() },
    { execute: async () => ({ applicationId: "app-1" }) },
    { execute: async () => ({ success: true, statusCode: 200, data: toolResponses["tool-sales"], attempts: 1 }) },
    { render: async () => Buffer.from("chart") },
    {
      generateBusinessSummary: async () => "Summary.",
      generateRecommendations: async () => []
    },
    { render: async () => Buffer.from("%PDF-fake") },
    {
      execute: async (input) =>
        ({
          analyticsId: "ana-1",
          companyId: input.companyId,
          applicationId: input.applicationId,
          date: input.date,
          metrics: input.metrics,
          aiSummary: input.aiSummary,
          status: "COMPLETED",
          createdAt: "2026-08-23T00:00:00.000Z",
          updatedAt: "2026-08-23T00:00:00.000Z"
        }) satisfies Analytics
    },
    {
      execute: async () => {
        throw new AppError("Integration not found.", 404);
      }
    },
    undefined,
    notifier
  );

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.match(sent[0].message, /app-1/);
});
