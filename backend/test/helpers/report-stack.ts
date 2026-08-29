import { AesGcmCredentialsCipher } from "../../src/infrastructure/crypto/credentials-cipher.js";
import { FirestoreAnalyticsRepository } from "../../src/infrastructure/firestore/repository/analytics.repository.js";
import { FirestoreIntegrationRepository } from "../../src/infrastructure/firestore/repository/integration.repository.js";
import { FirestoreReportSettingsRepository } from "../../src/infrastructure/firestore/repository/report-settings.repository.js";
import { HttpToolExecutor } from "../../src/infrastructure/api-client/http-tool-executor.js";
import { ChartJsChartRenderer } from "../../src/infrastructure/reports/chartjs-chart-renderer.js";
import { PdfKitReportRenderer } from "../../src/infrastructure/reports/pdfkit-report-renderer.js";
import { RedisToolRegistryRepository } from "../../src/infrastructure/redis/tool-registry.repository.js";
import type { ActivityLogger } from "../../src/modules/activity-logs/domain/ports/activity-logger.js";
import type { SystemNotifier } from "../../src/modules/notifications/domain/ports/system-notifier.js";
import type { ReportDeliveryPort } from "../../src/modules/reports/domain/ports/report-delivery.js";
import { ExecuteToolUseCase } from "../../src/modules/ai/tools/usecase/execute-tool.usecase.js";
import { GetToolByIdUseCase } from "../../src/modules/ai/tools/usecase/get-tool-by-id.usecase.js";
import { RegisterToolsUseCase } from "../../src/modules/ai/tools/usecase/register-tools.usecase.js";
import { GetAnalyticsUseCase } from "../../src/modules/analytics/usecase/get-analytics.usecase.js";
import { ListAnalyticsForApplicationUseCase } from "../../src/modules/analytics/usecase/list-analytics-for-application.usecase.js";
import { ListAnalyticsUseCase } from "../../src/modules/analytics/usecase/list-analytics.usecase.js";
import { SaveAnalyticsSnapshotUseCase } from "../../src/modules/analytics/usecase/save-analytics-snapshot.usecase.js";
import { GetIntegrationUseCase } from "../../src/modules/integrations/usecase/get-integration.usecase.js";
import type { ReportNarrativeInput, ReportNarratorPort } from "../../src/modules/reports/domain/ports/report-narrator.js";
import { GetReportSettingsUseCase } from "../../src/modules/report-settings/usecase/get-report-settings.usecase.js";
import { ListActiveReportSettingsUseCase } from "../../src/modules/report-settings/usecase/list-active-report-settings.usecase.js";
import type { ReportSettings } from "../../src/modules/report-settings/domain/entities/report-settings.entity.js";
import { GenerateReportUseCase } from "../../src/modules/reports/usecase/generate-report.usecase.js";
import { DownloadReportUseCase } from "../../src/modules/reports/usecase/download-report.usecase.js";
import { ListReportsUseCase } from "../../src/modules/reports/usecase/list-reports.usecase.js";
import { anIntegration, aTool, reportSettings, testEncryptionKey } from "./fixtures.js";
import { FakeFirestore } from "./firestore.js";
import { createReportStore } from "./report-storage.js";
import { CustomerApi, type ReceivedRequest } from "./http.js";
import { FakeRedis } from "./redis.js";
import { loopbackRequester } from "./loopback-requester.js";

/**
 * The real Milestone 15 report-generation stack, wired exactly as
 * modules/reports/index.ts wires it, over in-memory Firestore/Redis and a real
 * local HTTP server standing in for the customer API.
 *
 * Shared by the report-flow and scheduled-report-flow integration tests: the
 * scheduling test needs a genuine GenerateReportUseCase at the end of the chain
 * to prove the worker really drives M15, and rebuilding this wiring in two
 * places would let the two copies drift.
 *
 * Only the narrator is a stand-in, because it is the OpenAI call.
 */

export const TOOL_ENDPOINTS: Record<string, string> = {
  "tool-sales": "/sales/trend",
  "tool-category": "/sales/by-category",
  "tool-top": "/products/top",
  "tool-stock": "/products/low-stock"
};

export const DEFAULT_BODIES: Record<string, unknown> = {
  "/sales/trend": [
    { month: "January", total_sales: 1000 },
    { month: "February", total_sales: 1500 }
  ],
  "/sales/by-category": {
    data: [
      { category: "Electronics", amount: 5000 },
      { category: "Books", amount: 1200 }
    ]
  },
  // Deliberately unsorted, and longer than five rows, so the Top 5 ranking is
  // proven to happen in the pipeline rather than being assumed of the API.
  "/products/top": [
    { productName: "Widget", unitsSold: 120 },
    { productName: "Sprocket", unitsSold: 400 },
    { productName: "Gadget", unitsSold: 90 },
    { productName: "Cog", unitsSold: 250 },
    { productName: "Flange", unitsSold: 310 },
    { productName: "Grommet", unitsSold: 5 }
  ],
  "/products/low-stock": [
    { sku: "BOLT-1", quantity: 2 },
    { sku: "NUT-7", quantity: 4 }
  ]
};

export type TestNarrator = ReportNarratorPort & { inputs: ReportNarrativeInput[] };

const createNarrator = (): TestNarrator => {
  const inputs: ReportNarrativeInput[] = [];

  return {
    inputs,
    generateBusinessSummary: async (input) => {
      inputs.push(input);
      return "Sales increased compared to the previous period.";
    },
    generateRecommendations: async () => ["Restock BOLT-1.", "Promote Sprocket."]
  };
};

export type ReportStackHarness = {
  /** Overrides for the single seeded report settings document. */
  settings?: Partial<ReportSettings>;
  /** Additional report settings documents, e.g. for other tenants. */
  extraSettings?: ReportSettings[];
  /** Per-path status/body overrides for the customer API. */
  responses?: Record<string, { status: number; body?: unknown }>;
  /** Register the four tools under this application instead of app-1. */
  toolOwner?: string;
  /**
   * Milestone 20. Left undefined by the existing report tests, which is exactly
   * how the use case behaves in a caller that does not audit — so their
   * behaviour is unchanged.
   */
  activityLogger?: ActivityLogger;
  /** Milestone 25, same convention: undefined means "a caller that does not notify". */
  systemNotifier?: SystemNotifier;
  /** Milestone 26, same convention: undefined means "a caller that does not deliver". */
  reportDelivery?: ReportDeliveryPort;
};

export const buildReportStack = async (harness: ReportStackHarness = {}) => {
  const firestore = new FakeFirestore();
  const redis = new FakeRedis();

  const customerApi = new CustomerApi((received: ReceivedRequest) => {
    const path = received.url.replace(/^\/api/, "").split("?")[0];
    const override = harness.responses?.[path];

    if (override) {
      return { status: override.status, body: override.body };
    }

    const body = DEFAULT_BODIES[path];

    return body === undefined ? { status: 404, body: { error: "unknown path" } } : { status: 200, body };
  });
  await customerApi.start();

  const integrationRepository = new FirestoreIntegrationRepository(
    firestore,
    new AesGcmCredentialsCipher(testEncryptionKey)
  );
  await integrationRepository.create(anIntegration({ baseApiUrl: `${customerApi.baseUrl}/api` }));

  const toolRegistry = new RedisToolRegistryRepository(redis);
  const owner = harness.toolOwner ?? "app-1";
  await new RegisterToolsUseCase(toolRegistry).execute(
    owner,
    Object.entries(TOOL_ENDPOINTS).map(([toolId, endpoint]) =>
      aTool({ toolId, toolName: toolId, endpoint, applicationId: owner })
    )
  );

  const settings = reportSettings(harness.settings);
  const reportSettingsRepository = new FirestoreReportSettingsRepository(firestore);
  await reportSettingsRepository.create(settings);

  for (const extra of harness.extraSettings ?? []) {
    await reportSettingsRepository.create(extra);

    // Every tenant needs its own integration for generation to be possible.
    if (extra.applicationId !== settings.applicationId) {
      await integrationRepository.create(
        anIntegration({
          integrationId: extra.applicationId,
          companyId: extra.companyId,
          baseApiUrl: `${customerApi.baseUrl}/api`
        })
      );
      await new RegisterToolsUseCase(toolRegistry).execute(
        extra.applicationId,
        Object.entries(TOOL_ENDPOINTS).map(([toolId, endpoint]) =>
          aTool({ toolId, toolName: toolId, endpoint, applicationId: extra.applicationId })
        )
      );
    }
  }

  const analyticsRepository = new FirestoreAnalyticsRepository(firestore);
  // Milestone 27. Shares the one FakeFirestore instance, so the report metadata
  // the pipeline writes is the same store the Reports read APIs are looking at
  // — exactly as production shares one Firestore.
  const reportStore = createReportStore({ firestore });
  const getIntegration = new GetIntegrationUseCase(integrationRepository);
  const getReportSettings = new GetReportSettingsUseCase(reportSettingsRepository);
  const narrator = createNarrator();

  const generateReport = new GenerateReportUseCase(
    getReportSettings,
    new GetToolByIdUseCase(toolRegistry),
    new ExecuteToolUseCase(toolRegistry, getIntegration, new HttpToolExecutor(loopbackRequester)),
    new ChartJsChartRenderer(),
    narrator,
    new PdfKitReportRenderer(),
    reportStore.storeReport,
    new SaveAnalyticsSnapshotUseCase(analyticsRepository),
    getIntegration,
    harness.activityLogger,
    harness.systemNotifier,
    harness.reportDelivery
  );

  return {
    settings,
    generateReport,
    getReportSettings,
    listActiveReportSettings: new ListActiveReportSettingsUseCase(reportSettingsRepository),
    customerApi,
    firestore,
    narrator,
    reportStore,
    reports: {
      list: new ListReportsUseCase(reportStore.repository),
      download: new DownloadReportUseCase(reportStore.repository, reportStore.storage)
    },
    analytics: {
      get: new GetAnalyticsUseCase(analyticsRepository),
      list: new ListAnalyticsUseCase(analyticsRepository),
      listForApplication: new ListAnalyticsForApplicationUseCase(analyticsRepository)
    }
  };
};
