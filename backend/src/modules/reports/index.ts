import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { resolveStorageConfig } from "../../config/storage.js";
import { resolveWhatsAppConfig } from "../../config/whatsapp.js";
import { OpenAiReportNarrator } from "../../infrastructure/llm/openai-report-narrator.js";
import { getOpenAiClient } from "../../infrastructure/llm/openai-client.js";
import { getReportQueue } from "../../infrastructure/queue/client.js";
import { BullMqReportQueue } from "../../infrastructure/queue/report-queue.js";
import { ChartJsChartRenderer } from "../../infrastructure/reports/chartjs-chart-renderer.js";
import { PdfKitReportRenderer } from "../../infrastructure/reports/pdfkit-report-renderer.js";
import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreReportRepository } from "../../infrastructure/firestore/repository/report.repository.js";
import { reportStorageBucket } from "../../infrastructure/storage/client.js";
import { FirebaseReportStorage } from "../../infrastructure/storage/firebase-report-storage.js";
import { WhatsAppCloudReportSender } from "../../infrastructure/whatsapp/whatsapp-cloud-report-sender.js";
import { getActivityLogger } from "../activity-logs/index.js";
import { getSaveAnalyticsSnapshotUseCase } from "../analytics/index.js";
import { getExecuteToolUseCase, getGetToolByIdUseCase } from "../ai/tools/index.js";
import { getGetIntegrationUseCase } from "../integrations/index.js";
import { getSystemNotifier } from "../notifications/index.js";
import { getGetReportSettingsUseCase, getListActiveReportSettingsUseCase } from "../report-settings/index.js";
import type { ChartRendererPort } from "./domain/ports/chart-renderer.js";
import type { ReportDeliveryPort } from "./domain/ports/report-delivery.js";
import type { ReportNarratorPort } from "./domain/ports/report-narrator.js";
import type { ReportPdfRendererPort } from "./domain/ports/report-pdf-renderer.js";
import type { ReportStoragePort } from "./domain/ports/report-storage.js";
import type { ReportRepository } from "./domain/repository/report.repository.js";
import { DownloadReportUseCase } from "./usecase/download-report.usecase.js";
import { GenerateReportUseCase } from "./usecase/generate-report.usecase.js";
import { ListReportsUseCase } from "./usecase/list-reports.usecase.js";
import { RunReportJobUseCase } from "./usecase/run-report-job.usecase.js";
import { ScheduleDueReportsUseCase } from "./usecase/schedule-due-reports.usecase.js";
import { StoreReportUseCase } from "./usecase/store-report.usecase.js";

let chartRenderer: ChartRendererPort | undefined;
let pdfRenderer: ReportPdfRendererPort | undefined;
let narrator: ReportNarratorPort | undefined;
let reportDelivery: ReportDeliveryPort | undefined;
let reportStorage: ReportStoragePort | undefined;
let reportRepository: ReportRepository | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time — this keeps the native canvas/PDFKit/OpenAI wiring out of code paths
 * that inject fakes, matching modules/ai/graph/index.ts and
 * modules/analytics/index.ts. The chart canvas in particular is expensive to
 * construct, so it is built once and reused.
 *
 * Every collaborator is an existing use case wired through a narrow port:
 * report settings (M15), tool lookup + tool execution (M10/M14), analytics
 * persistence (M13), and the integration lookup (M8). Nothing here
 * re-implements HTTP, authentication, retries, or tenant scoping.
 */
const getChartRenderer = (): ChartRendererPort => {
  chartRenderer ??= new ChartJsChartRenderer();

  return chartRenderer;
};

const getPdfRenderer = (): ReportPdfRendererPort => {
  pdfRenderer ??= new PdfKitReportRenderer();

  return pdfRenderer;
};

const getReportNarrator = (): ReportNarratorPort => {
  narrator ??= new OpenAiReportNarrator(getOpenAiClient(), env.OPENAI_MODEL);

  return narrator;
};

/**
 * Milestone 26. Always constructed, even when WhatsApp is not configured: the
 * sender itself reports "not configured" as a SKIPPED delivery, so there is one
 * code path rather than a wired-versus-unwired branch that only production can
 * take.
 *
 * A *partly* configured deployment is warned about exactly once, by variable
 * name and never by value — a token, a phone number id and a template name are
 * all credentials or account identifiers.
 */
const getReportDelivery = (): ReportDeliveryPort => {
  if (!reportDelivery) {
    const resolution = resolveWhatsAppConfig(env);

    if (!resolution.configured && resolution.missing.length > 0) {
      logger.warn("WhatsApp report delivery is disabled; required configuration is not set.", {
        missing: resolution.missing.join(", ")
      });
    }

    reportDelivery = new WhatsAppCloudReportSender(resolution);
  }

  return reportDelivery;
};

/**
 * Milestone 27. Unlike WhatsApp, storage is required rather than opt-in — the
 * bucket name is a required environment variable, so an unconfigured deployment
 * fails at startup with a named variable instead of failing every morning
 * inside a worker.
 */
const getReportStorage = (): ReportStoragePort => {
  reportStorage ??= new FirebaseReportStorage(reportStorageBucket);

  return reportStorage;
};

const getReportRepository = (): ReportRepository => {
  reportRepository ??= new FirestoreReportRepository(firestore);

  return reportRepository;
};

/**
 * Internal (no REST route): the `Store Report` step of the Report Generation
 * Flow calls this, the same way `Store Analytics` reaches
 * `SaveAnalyticsSnapshotUseCase`. Reports are written only by the pipeline —
 * the architecture defines no endpoint that creates one.
 */
export const getStoreReportUseCase = (): StoreReportUseCase =>
  new StoreReportUseCase(getReportRepository(), getReportStorage());

/** `GET /api/reports`. */
export const getListReportsUseCase = (): ListReportsUseCase => new ListReportsUseCase(getReportRepository());

/** `GET /api/reports/:reportId`. */
export const getDownloadReportUseCase = (): DownloadReportUseCase =>
  new DownloadReportUseCase(getReportRepository(), getReportStorage());

/**
 * Report generation is internal — no REST route and no dedicated AI permission
 * exist for it in the architecture, so it is exposed as a use case for the
 * scheduling milestone to call.
 */
export const getGenerateReportUseCase = (): GenerateReportUseCase =>
  new GenerateReportUseCase(
    getGetReportSettingsUseCase(),
    getGetToolByIdUseCase(),
    getExecuteToolUseCase(),
    getChartRenderer(),
    getReportNarrator(),
    getPdfRenderer(),
    getStoreReportUseCase(),
    getSaveAnalyticsSnapshotUseCase(),
    getGetIntegrationUseCase(),
    getActivityLogger(),
    getSystemNotifier(),
    getReportDelivery()
  );

/**
 * Milestone 16. The scheduler reads across tenants through the internal
 * report-settings use case and hands work to BullMQ through the queue port;
 * the worker re-enters the tenant-scoped path and reuses M15 generation whole.
 */
export const getScheduleDueReportsUseCase = (): ScheduleDueReportsUseCase =>
  new ScheduleDueReportsUseCase(getListActiveReportSettingsUseCase(), new BullMqReportQueue(getReportQueue()));

export const getRunReportJobUseCase = (): RunReportJobUseCase =>
  new RunReportJobUseCase(getGetReportSettingsUseCase(), getGenerateReportUseCase());
