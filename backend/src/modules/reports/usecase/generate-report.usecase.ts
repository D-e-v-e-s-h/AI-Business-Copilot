import { logger, toErrorMessage } from "../../../config/logger.js";
import { SYSTEM_ACTOR_USER_ID } from "../../activity-logs/domain/entities/activity-log.entity.js";
import type { ActivityLogger } from "../../activity-logs/domain/ports/activity-logger.js";
import type { Analytics } from "../../analytics/domain/entities/analytics.entity.js";
import {
  REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION,
  REPORT_NOTIFICATION_PERMISSION,
  REPORT_NOTIFICATION_REDIRECT_PATH
} from "../../notifications/domain/constants/system-notification-audience.js";
import type { SystemNotificationRecord, SystemNotifier } from "../../notifications/domain/ports/system-notifier.js";
import type {
  ReportSectionKey,
  ReportSettings
} from "../../report-settings/domain/entities/report-settings.entity.js";
import type {
  CategorySalesSlice,
  LowStockProduct,
  ReportSectionData,
  ReportSections,
  SalesTrendPoint,
  TopProduct
} from "../domain/entities/report.entity.js";
import { REPORT_SECTION_TITLES } from "../domain/entities/report.entity.js";
import type { StoredReport } from "../domain/entities/stored-report.entity.js";
import type { AnalyticsSnapshotWriterPort } from "../domain/ports/analytics-snapshot-writer.js";
import type { ApplicationNameLookupPort } from "../domain/ports/application-lookup.js";
import type { ChartRendererPort } from "../domain/ports/chart-renderer.js";
import type { ReportDeliveryPort, ReportDeliveryResult } from "../domain/ports/report-delivery.js";
import type { ReportNarrativeInput, ReportNarratorPort } from "../domain/ports/report-narrator.js";
import type { ReportPdfRendererPort } from "../domain/ports/report-pdf-renderer.js";
import type { ReportSettingsLookupPort } from "../domain/ports/report-settings-lookup.js";
import type { ReportStoreWriterPort } from "../domain/ports/report-store-writer.js";
import type { ToolExecutionPort, ToolLookupPort } from "../domain/ports/tool-execution.js";
import { describeUndeliverableSettings } from "../domain/services/report-delivery-policy.service.js";
import { isValidReportDate } from "../domain/services/report-date.service.js";
import { buildAnalyticsMetrics } from "../domain/services/report-metrics.service.js";
import {
  normalizeCategoryWiseSales,
  normalizeLowStockProducts,
  normalizeSalesTrend,
  normalizeTopProducts
} from "../domain/services/report-normalizer.service.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";

export type GenerateReportInput = {
  companyId: string;
  applicationId: string;
  /** YYYY-MM-DD. Defaults to today (UTC). */
  date?: string;
};

export type GenerateReportResult =
  | { status: "SKIPPED"; reason: string }
  | {
      status: "GENERATED";
      date: string;
      pdf: Buffer;
      sections: ReportSections;
      businessSummary: string;
      recommendations: string[];
      analytics: Analytics;
      /** Milestone 27 — the `reports` metadata document written by `Store Report`. */
      report: StoredReport;
      /**
       * What became of the "Send WhatsApp Report" step. Always present on a
       * generated report — including as a `SKIPPED` result for a caller that
       * wired no delivery at all — so the outcome is never simply absent.
       */
      delivery: ReportDeliveryResult;
    };

const unavailable = (reason: string): ReportSectionData<never> => ({ status: "UNAVAILABLE", reason });

const rowsOf = <TRow>(section: ReportSectionData<TRow>): TRow[] =>
  section.status === "AVAILABLE" ? section.rows : [];

const today = (): string => new Date().toISOString().slice(0, 10);

/** Mirrors OpenAiReportNarrator's own fallback, for a narrator port that throws. */
const NARRATIVE_FALLBACK = "A business summary could not be generated for this report.";

/**
 * Architecture_Design.excalidraw "Report Generation Flow", complete. Scheduling
 * arrived in Milestone 16, the activity log step in Milestone 20, the
 * notification step in Milestone 25, WhatsApp delivery in Milestone 26 and
 * report storage in Milestone 27:
 *
 *   Report Settings → sectionToolMapping → Tool Registry → M14 Tool Execution
 *     → Raw API response → sectionFieldMapping normalization
 *     → Charts / AI narratives → PDFKit → Store Report → Send WhatsApp Report
 *     → Store Analytics → Create Activity Log → Create Notification
 *
 * Invoked internally (no REST route): neither the Excalidraw REPORT SETTINGS
 * API table nor the frozen permission matrix defines a generate-report endpoint
 * or permission, so exposing one would be inventing an API. This mirrors how
 * the Tool Registry (M10) and Tool Execution (M14) are internal-only.
 *
 * A returned result rather than a thrown error models the Excalidraw's
 * "Is Report Enabled? → No → Skip" branch, and lets the future cron distinguish
 * "nothing to do" from a failure. `reportTime`/`timezone` are read but not acted
 * on — they govern scheduling, which is a later milestone.
 */
export class GenerateReportUseCase {
  public constructor(
    private readonly reportSettingsLookup: ReportSettingsLookupPort,
    private readonly toolLookup: ToolLookupPort,
    private readonly toolExecution: ToolExecutionPort,
    private readonly chartRenderer: ChartRendererPort,
    private readonly narrator: ReportNarratorPort,
    private readonly pdfRenderer: ReportPdfRendererPort,
    /**
     * Milestone 27. Required, unlike the three optional ports below: the
     * Excalidraw states "Store Report is a required step", and delivery is
     * gated behind it, so a caller that wired no storage could not produce a
     * report at all. There is no "a caller that does not store" mode.
     */
    private readonly storeReport: ReportStoreWriterPort,
    private readonly analyticsWriter: AnalyticsSnapshotWriterPort,
    private readonly applicationNameLookup: ApplicationNameLookupPort,
    private readonly activityLogger?: ActivityLogger,
    private readonly systemNotifier?: SystemNotifier,
    /**
     * Milestone 26. Optional for the same reason `activityLogger` and
     * `systemNotifier` are: a caller that wires no delivery behaves exactly as
     * this use case did before the step existed.
     */
    private readonly reportDelivery?: ReportDeliveryPort
  ) {}

  public async execute(input: GenerateReportInput): Promise<GenerateReportResult> {
    // Throws 404 NOT_FOUND when the application has no settings or belongs to
    // another company — tenant isolation is enforced by the lookup itself.
    const settings = await this.reportSettingsLookup.execute(input.companyId, input.applicationId);

    if (!settings.isEnabled) {
      return { status: "SKIPPED", reason: "Reporting is disabled for this application." };
    }

    const date = input.date ?? today();

    if (!isValidReportDate(date)) {
      throw new AppError(`"${date}" is not a valid report date (expected YYYY-MM-DD).`, 400, ERROR_CODES.VALIDATION_ERROR);
    }

    // The four sections are independent, so their tool calls run concurrently.
    // Concurrency is bounded by construction: there are exactly four sections,
    // and only those that are selected and fully mapped issue a call at all.
    // `buildSection` isolates each one, so a section that fails — or a port that
    // rejects outright — cannot stop the others from being processed.
    const [salesTrend, categoryWiseSales, topProducts, lowStockProducts] = await Promise.all([
      this.buildSection(settings, "salesTrend", input.companyId, (response) =>
        normalizeSalesTrend(response, settings.sectionFieldMapping.salesTrend!)
      ),
      this.buildSection(settings, "categoryWiseSales", input.companyId, (response) =>
        normalizeCategoryWiseSales(response, settings.sectionFieldMapping.categoryWiseSales!)
      ),
      this.buildSection(settings, "topProducts", input.companyId, (response) =>
        normalizeTopProducts(response, settings.sectionFieldMapping.topProducts!)
      ),
      this.buildSection(settings, "lowStockProducts", input.companyId, (response) =>
        normalizeLowStockProducts(response, settings.sectionFieldMapping.lowStockProducts!)
      )
    ]);

    const sections: ReportSections = { salesTrend, categoryWiseSales, topProducts, lowStockProducts };

    const narrativeInput: ReportNarrativeInput = {
      date,
      salesTrend: rowsOf<SalesTrendPoint>(sections.salesTrend),
      categoryWiseSales: rowsOf<CategorySalesSlice>(sections.categoryWiseSales),
      topProducts: rowsOf<TopProduct>(sections.topProducts),
      lowStockProducts: rowsOf<LowStockProduct>(sections.lowStockProducts)
    };

    // Narratives and charts are independent of each other too. Each is defended
    // at the port boundary so an unavailable OpenAI or a failed render degrades
    // that one part of the report rather than losing the whole document.
    const [businessSummary, recommendations, salesTrendChart, categoryWiseSalesChart] = await Promise.all([
      this.narrator.generateBusinessSummary(narrativeInput).catch(() => NARRATIVE_FALLBACK),
      this.narrator.generateRecommendations(narrativeInput).catch(() => []),
      this.renderChart("bar", REPORT_SECTION_TITLES.salesTrend, "Sales", sections.salesTrend),
      this.renderChart("pie", REPORT_SECTION_TITLES.categoryWiseSales, "Sales", sections.categoryWiseSales)
    ]);

    const application = await this.applicationNameLookup.execute(input.companyId, input.applicationId).catch(() => null);
    const applicationName = application?.applicationName ?? input.applicationId;

    const pdf = await this.pdfRenderer.render({
      applicationName,
      date,
      businessSummary,
      recommendations,
      sections,
      salesTrendChart,
      categoryWiseSalesChart
    });

    // Excalidraw Report Generation Flow: "Generate PDF (PDFKit) → Store Report
    // → Send WhatsApp Report". Milestone 27.
    //
    // Deliberately *not* guarded, and deliberately ahead of delivery. "Store
    // Report is a required step. If report storage fails, the report-generation
    // job fails and BullMQ retries the job. WhatsApp delivery does not begin
    // until the report is successfully stored." So a rejection here escapes
    // this method, fails the worker's job, and is retried by the existing
    // bounded `attempts: 3` policy — no new queue, job type or notification.
    //
    // Putting storage first also makes that retry safe in a way the reverse
    // order would not: because delivery cannot start until the bytes are
    // stored, a storage failure can never leave a report already sent to a
    // phone and then send it a second time on the retry.
    const storedReport = await this.storeReport.execute({
      companyId: input.companyId,
      applicationId: input.applicationId,
      reportSettingId: settings.reportSettingId,
      reportDate: date,
      pdf
    });

    // Excalidraw Report Generation Flow: "Send WhatsApp Report → Store
    // Analytics". The step sits exactly where the diagram puts it, but it is
    // explicitly *not* a gate on what follows: the three steps after it record
    // that a report was produced, which remains true whether or not it reached
    // a phone. A failed send must never cost the company its analytics
    // snapshot, its audit entry or its "report generated" notice.
    const delivery = await this.deliverReport(settings, input, date, applicationName, pdf);

    const analytics = await this.analyticsWriter.execute({
      companyId: input.companyId,
      applicationId: input.applicationId,
      date,
      metrics: buildAnalyticsMetrics(sections),
      aiSummary: businessSummary
    });

    // Excalidraw trigger table: "Report Generated → Create activity log", and
    // the "Activity log" step of the Daily Analytics Report flow. Reached only
    // on the GENERATED branch — a report skipped because reporting is disabled
    // is not activity, and the "Is Report Enabled? → No → Skip" branch has
    // already returned above.
    //
    // Report generation is driven by the Milestone 16 scheduler, which has no
    // JWT and no user, so the actor is the reserved SYSTEM value rather than an
    // invented or omitted userId. Metadata carries which sections were produced
    // — never their rows, which are business data (decision D4).
    await this.activityLogger?.record({
      companyId: input.companyId,
      userId: SYSTEM_ACTOR_USER_ID,
      action: "GENERATE",
      resource: "REPORT",
      // Milestone 27: the entry says `resource: "REPORT"`, so its `resourceId`
      // is now the report's own id rather than the analytics snapshot's. Until
      // Collection 10 existed there was no report to point at; now there is,
      // and the audit entry resolves straight to `GET /api/reports/:reportId`.
      // `analyticsId` moves into metadata, so nothing that was recorded before
      // is lost. Neither the action nor the resource vocabulary changes —
      // "GENERATE" and "REPORT" were both already in the M20 vocabulary.
      resourceId: storedReport.reportId,
      metadata: {
        applicationId: input.applicationId,
        reportDate: date,
        analyticsId: analytics.analyticsId,
        availableSections: (Object.keys(sections) as ReportSectionKey[]).filter(
          (section) => sections[section].status === "AVAILABLE"
        )
      }
    });

    // Excalidraw notification trigger table: "Report Generated → Notify that the
    // daily report has been generated → Users with required report permission",
    // and the "Create Notification" node of the Daily Analytics Report flow —
    // the step Milestone 21 deferred for want of a recipient.
    //
    // There is no acting user here, so the recipients are resolved from the
    // `notification_recipients` directory by permission and each gets their own
    // ordinary notification document (approved decisions 6 and 8). Reached only
    // on the GENERATED branch, for the same reason as the audit entry above.
    //
    // The message carries the application's name and the report date only —
    // never a metric, a product name or any other row of the report, which are
    // the customer's business data.
    await this.systemNotifier?.notifySystem({
      companyId: input.companyId,
      permission: REPORT_NOTIFICATION_PERMISSION,
      // Milestone 40. The one destination the architecture defines: the
      // Excalidraw's notification sample document shows
      // `"redirectPath": "/reports"` on exactly this trigger. Every other
      // trigger leaves it null, because no route map exists for them and
      // guessing one would send a reader somewhere that may not exist.
      redirectPath: REPORT_NOTIFICATION_REDIRECT_PATH,
      message: `The ${date} report for "${applicationName}" has been generated.`
    });

    // Excalidraw notification trigger table: "Report Delivery Failed → Notify
    // the owner about delivery failure", the row its own Recipient column
    // marked "Deferred until WhatsApp delivery exists".
    //
    // Sent only for FAILED — never for SKIPPED, which means delivery was not
    // attempted for a platform-level reason nobody in this company could act
    // on. Sent *after* the success notice rather than instead of it: both facts
    // are true, and the owner needs to know the report exists as well as that
    // it did not arrive.
    //
    // The reason is a status code or a settings field, never a phone number, a
    // token or a provider response body.
    if (delivery.status === "FAILED") {
      await this.notifySystemSafely({
        companyId: input.companyId,
        permission: REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION,
        type: "FAILURE",
        message: `The ${date} report for "${applicationName}" could not be delivered. ${delivery.reason}`
      });
    }

    return {
      status: "GENERATED",
      date,
      pdf,
      sections,
      businessSummary,
      recommendations,
      analytics,
      report: storedReport,
      delivery
    };
  }

  /**
   * "Send WhatsApp Report", isolated three ways over:
   *
   *  - no port wired → the step is skipped and the report is unchanged;
   *  - the company's own settings cannot address a message → FAILED without a
   *    call, so an unconfigured destination is reported rather than sent
   *    somewhere;
   *  - the port rejects in violation of its never-throws contract → FAILED.
   *
   * The last one is the guarantee that matters most: after this method, report
   * generation always continues to the analytics snapshot.
   */
  private async deliverReport(
    settings: ReportSettings,
    input: GenerateReportInput,
    date: string,
    applicationName: string,
    pdf: Buffer
  ): Promise<ReportDeliveryResult> {
    if (!this.reportDelivery) {
      return { status: "SKIPPED", reason: "No report delivery is wired for this caller." };
    }

    const undeliverable = describeUndeliverableSettings(settings);

    if (undeliverable) {
      return { status: "FAILED", reason: undeliverable, attempts: 0 };
    }

    try {
      return await this.reportDelivery.deliver({
        companyId: input.companyId,
        applicationId: input.applicationId,
        applicationName,
        date,
        channel: settings.deliveryChannel,
        // Non-null by construction: `describeUndeliverableSettings` above
        // returns a reason for every channel that requires a destination and
        // has none.
        destination: settings.deliveryDestination!,
        pdf
      });
    } catch (error) {
      return {
        status: "FAILED",
        reason: `The delivery channel failed unexpectedly: ${error instanceof Error ? error.message : String(error)}`,
        attempts: 0
      };
    }
  }

  /**
   * `SystemNotifier.notifySystem` never rejects by contract, and the "Report
   * Generated" call above relies on that contract unchanged. This one adds a
   * guard anyway, because it runs on the failure path: a delivery failure that
   * also lost its notification would be an event with no trace at all.
   */
  private async notifySystemSafely(record: SystemNotificationRecord): Promise<void> {
    try {
      await this.systemNotifier?.notifySystem(record);
    } catch (error) {
      logger.error("Failed to notify report delivery failure.", {
        companyId: record.companyId,
        errorMessage: toErrorMessage(error)
      });
    }
  }

  /**
   * Resolves one section deterministically: it must be selected, mapped to a
   * toolId and to field paths, and that tool must belong to this application.
   * Any miss — including a failed API call — makes the section "No data
   * available" rather than failing the whole report, so the owner still
   * receives every section that could be produced.
   */
  private async buildSection<TRow>(
    settings: ReportSettings,
    section: ReportSectionKey,
    companyId: string,
    normalize: (response: unknown) => ReportSectionData<TRow>
  ): Promise<ReportSectionData<TRow>> {
    // Failure isolation for the concurrent run: M14 reports expected failures in
    // its result rather than throwing, but a rejecting port must still degrade
    // this one section instead of the whole report.
    return this.resolveSection(settings, section, companyId, normalize).catch(() =>
      unavailable(`"${section}" could not be produced.`)
    );
  }

  private async resolveSection<TRow>(
    settings: ReportSettings,
    section: ReportSectionKey,
    companyId: string,
    normalize: (response: unknown) => ReportSectionData<TRow>
  ): Promise<ReportSectionData<TRow>> {
    if (!settings.selectedSections.includes(section)) {
      return unavailable(`"${section}" is not selected in the report settings.`);
    }

    const toolId = settings.sectionToolMapping[section];

    if (!toolId) {
      return unavailable(`"${section}" has no sectionToolMapping entry.`);
    }

    if (!settings.sectionFieldMapping[section]) {
      return unavailable(`"${section}" has no sectionFieldMapping entry.`);
    }

    // Explicit application-scoped check before any call is attempted, so a
    // mapping pointing at another application's tool reports precisely that.
    const tool = await this.toolLookup.execute(settings.applicationId, toolId);

    if (!tool || tool.applicationId !== settings.applicationId) {
      return unavailable(`The tool mapped to "${section}" does not belong to this application.`);
    }

    // Milestone 14 owns validation, credentials, error policy and retries.
    const execution = await this.toolExecution.execute({
      companyId,
      applicationId: settings.applicationId,
      toolId,
      parameters: {}
    });

    if (!execution.success) {
      return unavailable(`The application's API could not be reached for "${section}".`);
    }

    return normalize(execution.data);
  }

  private async renderChart(
    type: "bar" | "pie",
    title: string,
    datasetLabel: string,
    section: ReportSectionData<{ label: string; value: number }>
  ): Promise<Buffer | null> {
    if (section.status !== "AVAILABLE") {
      return null;
    }

    // A rendering failure degrades that one chart to "No data available"; the
    // rest of the report is still produced.
    return this.chartRenderer
      .render({
        type,
        title,
        datasetLabel,
        labels: section.rows.map((row) => row.label),
        values: section.rows.map((row) => row.value)
      })
      .catch(() => null);
  }
}
