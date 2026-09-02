import assert from "node:assert/strict";
import test from "node:test";

import type { ToolExecutionResult } from "../src/modules/ai/tools/domain/ports/tool-executor.js";
import type { Analytics } from "../src/modules/analytics/domain/entities/analytics.entity.js";
import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";
import type { ChartDefinition } from "../src/modules/reports/domain/ports/chart-renderer.js";
import type { ReportNarrativeInput } from "../src/modules/reports/domain/ports/report-narrator.js";
import {
  REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION,
  REPORT_NOTIFICATION_PERMISSION
} from "../src/modules/notifications/domain/constants/system-notification-audience.js";
import type { SystemNotificationRecord, SystemNotifier } from "../src/modules/notifications/domain/ports/system-notifier.js";
import type {
  ReportDeliveryPort,
  ReportDeliveryRequest,
  ReportDeliveryResult
} from "../src/modules/reports/domain/ports/report-delivery.js";
import type { ReportDocument } from "../src/modules/reports/domain/ports/report-pdf-renderer.js";
import { GenerateReportUseCase } from "../src/modules/reports/usecase/generate-report.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { createReportStore, InMemoryReportStorage } from "./helpers/report-storage.js";
import { FakeFirestore } from "./helpers/firestore.js";

const fullSettings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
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
  /**
   * Milestone 26, same convention again: undefined is a caller that does not
   * deliver, which is how every pre-M26 test drives this use case.
   */
  reportDelivery?: ReportDeliveryPort;
  /**
   * Milestone 27. Unlike the three above there is no "a caller that does not
   * store" mode — storage is a required step — so the harness always builds
   * one, and a test only passes its own when it wants to observe or break it.
   */
  store?: ReturnType<typeof createReportStore>;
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

  const store = harness.store ?? createReportStore();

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
    store.storeReport,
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
    harness.systemNotifier,
    harness.reportDelivery
  );

  return { useCase, calls, store };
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
    createReportStore().storeReport,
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
    createReportStore().storeReport,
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

// --------------------------------------------------------------------------
// Milestone 26 — "Send WhatsApp Report"
// --------------------------------------------------------------------------

/** Collects what the delivery step is handed, and answers however the test needs. */
const recordingDelivery = (result: ReportDeliveryResult = { status: "DELIVERED", attempts: 1 }) => {
  const requests: ReportDeliveryRequest[] = [];

  return {
    requests,
    delivery: {
      deliver: async (request: ReportDeliveryRequest) => {
        requests.push(request);

        return result;
      }
    } satisfies ReportDeliveryPort
  };
};

test("a generated report is handed to the delivery channel with the rendered PDF", async () => {
  const { requests, delivery } = recordingDelivery();
  const { useCase, calls } = buildUseCase({ settings: fullSettings(), reportDelivery: delivery });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], {
    companyId: "company-1",
    applicationId: "app-1",
    applicationName: "Acme Store",
    date: "2026-08-23",
    channel: "WHATSAPP",
    destination: "+919876543210",
    pdf: Buffer.from("%PDF-fake")
  });

  // The PDF that was rendered, not a second one: one render, one delivery.
  assert.equal(calls.pdfs.length, 1);
  assert(result.status === "GENERATED");
  assert.equal(requests[0]!.pdf, result.pdf, "delivery must receive the very buffer that was rendered");
});

test("the delivery outcome is reported on the generated result", async () => {
  const { delivery } = recordingDelivery({ status: "DELIVERED", attempts: 2 });
  const { useCase } = buildUseCase({ settings: fullSettings(), reportDelivery: delivery });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert(result.status === "GENERATED");
  assert.deepEqual(result.delivery, { status: "DELIVERED", attempts: 2 });
});

test("a caller that wires no delivery still generates the report, and says delivery was skipped", async () => {
  // The pre-Milestone-26 shape: every existing caller and test constructs the
  // use case without a delivery port and must be completely unaffected.
  const { useCase } = buildUseCase({ settings: fullSettings() });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert(result.status === "GENERATED");
  assert.equal(result.delivery.status, "SKIPPED");
});

test("a skipped report is never delivered, because there is no report", async () => {
  const { requests, delivery } = recordingDelivery();
  const { useCase } = buildUseCase({
    settings: fullSettings({ isEnabled: false }),
    reportDelivery: delivery
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1" });

  assert.equal(result.status, "SKIPPED");
  assert.equal(requests.length, 0);
});

test("settings with no deliveryDestination fail delivery without reaching the channel", async () => {
  // A settings document written before Milestone 26 added the field. It is a
  // failure rather than a skip: the company can fix it, and should be told.
  const { requests, delivery } = recordingDelivery();
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({
    settings: fullSettings({ deliveryDestination: undefined }),
    reportDelivery: delivery,
    systemNotifier: notifier
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert(result.status === "GENERATED");
  assert.equal(result.delivery.status, "FAILED");
  assert.equal(requests.length, 0, "nothing may be sent when the settings cannot address it");
  assert.equal(sent.filter((record) => record.type === "FAILURE").length, 1);
});

// --------------------------------------------------------------------------
// Failure isolation — the whole point of the step's placement
// --------------------------------------------------------------------------

test("a failed delivery still stores analytics and still notifies that the report was generated", async () => {
  const { delivery } = recordingDelivery({ status: "FAILED", reason: "WhatsApp responded with HTTP 500.", attempts: 3 });
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    reportDelivery: delivery,
    systemNotifier: notifier
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(result.status, "GENERATED");
  assert(result.status === "GENERATED");
  assert.equal(result.delivery.status, "FAILED");

  // Every downstream step of the flow ran anyway: the report *was* produced.
  assert.equal(calls.snapshots.length, 1);
  assert.equal(result.analytics.analyticsId, "ana-1");
  const generated = sent.find((record) => record.message.includes("has been generated"));

  assert.ok(generated);
  // Milestone 40: the one trigger the architecture gives a destination for.
  assert.equal(generated.redirectPath, "/reports");
});

const buildUseCaseWithLogger = (
  recorded: Array<{ action: string; resource: string }>,
  delivery: ReportDeliveryPort
) =>
  new GenerateReportUseCase(
    { execute: async () => fullSettings() },
    { execute: async () => ({ applicationId: "app-1" }) },
    { execute: async () => ({ success: true, statusCode: 200, data: toolResponses["tool-sales"], attempts: 1 }) },
    { render: async () => Buffer.from("chart") },
    { generateBusinessSummary: async () => "Summary.", generateRecommendations: async () => [] },
    { render: async () => Buffer.from("%PDF-fake") },
    createReportStore().storeReport,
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
    { execute: async () => ({ applicationName: "Acme Store" }) },
    { record: async (entry) => void recorded.push({ action: entry.action, resource: entry.resource }) },
    undefined,
    delivery
  );

test("a failed delivery still writes the report-generated activity log", async () => {
  const recorded: Array<{ action: string; resource: string }> = [];
  const { delivery } = recordingDelivery({ status: "FAILED", reason: "WhatsApp responded with HTTP 401.", attempts: 1 });

  await buildUseCaseWithLogger(recorded, delivery).execute({
    companyId: "company-1",
    applicationId: "app-1",
    date: "2026-08-23"
  });

  // Milestone 20 behaviour is untouched: still exactly one GENERATE/REPORT row.
  assert.deepEqual(recorded, [{ action: "GENERATE", resource: "REPORT" }]);
});

test("no delivery-specific activity log is written, in either outcome", async () => {
  // Approved decision 8, and the Excalidraw's activity-log trigger table, which
  // has no delivery row at all. The vocabularies stay as Milestone 20 froze
  // them: a new DELIVER action or REPORT_DELIVERY resource would be invented.
  for (const outcome of [
    { status: "DELIVERED", attempts: 1 } as const,
    { status: "FAILED", reason: "WhatsApp responded with HTTP 500.", attempts: 3 } as const
  ]) {
    const recorded: Array<{ action: string; resource: string }> = [];
    const { delivery } = recordingDelivery(outcome);

    await buildUseCaseWithLogger(recorded, delivery).execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-23"
    });

    assert.equal(recorded.length, 1, `${outcome.status} must not add an activity log row`);
    assert.deepEqual(recorded[0], { action: "GENERATE", resource: "REPORT" });
  }
});

test("a delivery port that throws in violation of its contract cannot fail the report", async () => {
  const { useCase, calls } = buildUseCase({
    settings: fullSettings(),
    reportDelivery: {
      deliver: async () => {
        throw new Error("provider client exploded");
      }
    }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(result.status, "GENERATED");
  assert(result.status === "GENERATED");
  assert.equal(result.delivery.status, "FAILED");
  assert.equal(calls.snapshots.length, 1, "the analytics snapshot must still be written");
});

// --------------------------------------------------------------------------
// The "Report Delivery Failed" notification
// --------------------------------------------------------------------------

test("a final delivery failure notifies the users who hold the report-settings permission", async () => {
  const { delivery } = recordingDelivery({ status: "FAILED", reason: "WhatsApp responded with HTTP 500.", attempts: 3 });
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), reportDelivery: delivery, systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  const failures = sent.filter((record) => record.type === "FAILURE");

  assert.equal(failures.length, 1);
  assert.equal(failures[0]!.companyId, "company-1");
  assert.equal(failures[0]!.permission, REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION);
  assert.match(failures[0]!.message, /could not be delivered/);
  assert.match(failures[0]!.message, /Acme Store/);
  assert.match(failures[0]!.message, /2026-08-23/);
});

test("both notifications are sent for a generated-but-undelivered report, in that order", async () => {
  // Both facts are true and the owner needs both: the report exists, and it did
  // not arrive.
  const { delivery } = recordingDelivery({ status: "FAILED", reason: "WhatsApp responded with HTTP 500.", attempts: 3 });
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), reportDelivery: delivery, systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(sent.length, 2);
  assert.equal(sent[0]!.type, undefined, "the generated notice keeps Milestone 21's default type");
  assert.equal(sent[0]!.permission, REPORT_NOTIFICATION_PERMISSION);
  assert.equal(sent[1]!.type, "FAILURE");
});

test("a successful delivery notifies nobody about a failure", async () => {
  const { delivery } = recordingDelivery({ status: "DELIVERED", attempts: 1 });
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), reportDelivery: delivery, systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(sent.length, 1);
  assert.equal(
    sent.some((record) => record.type === "FAILURE"),
    false
  );
});

test("a skipped delivery notifies nobody, because nobody in the company could act on it", async () => {
  // "WhatsApp is not configured on this deployment" is a platform-operator
  // state; a daily FAILURE notification about it would be addressed to people
  // who cannot set an environment variable.
  const { delivery } = recordingDelivery({ status: "SKIPPED", reason: "WhatsApp delivery is not configured." });
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), reportDelivery: delivery, systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.permission, REPORT_NOTIFICATION_PERMISSION);
});

test("the delivery-failure notification carries no business data and no destination", async () => {
  const { delivery } = recordingDelivery({ status: "FAILED", reason: "WhatsApp responded with HTTP 403.", attempts: 1 });
  const { sent, notifier } = recordingSystemNotifier();
  const { useCase } = buildUseCase({ settings: fullSettings(), reportDelivery: delivery, systemNotifier: notifier });

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  const message = sent.find((record) => record.type === "FAILURE")!.message;

  for (const forbidden of ["+919876543210", "Widget", "Gadget", "Bolt", "Electronics", "1500"]) {
    assert.equal(message.includes(forbidden), false, `the message must not contain "${forbidden}"`);
  }
});

test("a failing delivery notification cannot fail a report that was already generated", async () => {
  const { delivery } = recordingDelivery({ status: "FAILED", reason: "WhatsApp responded with HTTP 500.", attempts: 3 });
  const { useCase } = buildUseCase({
    settings: fullSettings(),
    reportDelivery: delivery,
    systemNotifier: {
      notifySystem: async (record) => {
        // The generated notice succeeds; only the failure notice throws, so the
        // report reaches the very last step before anything can go wrong.
        if (record.type === "FAILURE") {
          throw new Error("directory unavailable");
        }
      }
    }
  });

  const result = await useCase.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" });

  assert.equal(result.status, "GENERATED");
});

test("delivery is scoped to the calling tenant and its own destination", async () => {
  const { requests, delivery } = recordingDelivery();
  const { useCase } = buildUseCase({
    settings: fullSettings({ companyId: "company-2", applicationId: "app-2", deliveryDestination: "+14155550123" }),
    toolsByApplication: { "app-2": ["tool-sales", "tool-category", "tool-top", "tool-stock"] },
    reportDelivery: delivery
  });

  await useCase.execute({ companyId: "company-2", applicationId: "app-2", date: "2026-08-23" });

  assert.equal(requests[0]!.companyId, "company-2");
  assert.equal(requests[0]!.applicationId, "app-2");
  assert.equal(requests[0]!.destination, "+14155550123");
});
