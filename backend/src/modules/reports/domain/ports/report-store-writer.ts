import type { StoredReport } from "../entities/stored-report.entity.js";
import type { StoreReportInput } from "../../usecase/store-report.usecase.js";

/**
 * The `Store Report` step of the Excalidraw Report Generation Flow, shaped like
 * `StoreReportUseCase.execute` — the same structural-port convention
 * `AnalyticsSnapshotWriterPort` uses for `Store Analytics`.
 *
 * Unlike the analytics, notification and delivery ports, **this one is expected
 * to reject**: "Store Report is a required step", so a failure must propagate
 * out of report generation and fail the BullMQ job.
 */
export interface ReportStoreWriterPort {
  execute(input: StoreReportInput): Promise<StoredReport>;
}
