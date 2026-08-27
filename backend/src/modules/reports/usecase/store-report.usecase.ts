import {
  buildReportFileName,
  buildReportId,
  buildReportStoragePath,
  computeReportExpiry,
  REPORT_CONTENT_TYPE,
  type StoredReport
} from "../domain/entities/stored-report.entity.js";
import type { ReportStoragePort } from "../domain/ports/report-storage.js";
import type { ReportRepository } from "../domain/repository/report.repository.js";

export type StoreReportInput = {
  companyId: string;
  applicationId: string;
  reportSettingId: string;
  /** `YYYY-MM-DD`, already validated by `isValidReportDate` upstream. */
  reportDate: string;
  pdf: Buffer;
};

/**
 * The Excalidraw Report Generation Flow's `Store Report` node: the object goes
 * to Cloud Storage, then the metadata document goes to Firestore.
 *
 * **Object first, metadata second**, which is the approved ordering and the one
 * that self-heals. If the object write succeeds and the metadata write fails,
 * the job fails, and the retry re-uploads to the same deterministic path —
 * harmlessly overwriting identical-purpose bytes — before re-attempting the
 * metadata. The reverse order would publish a report document pointing at bytes
 * that do not exist, which every reader would then have to treat as a 404 it
 * could not distinguish from expiry.
 *
 * **Nothing here is caught.** "Store Report is a required step. If report
 * storage fails, the report-generation job fails and BullMQ retries the job" —
 * so a failure must propagate through `GenerateReportUseCase` and out to the
 * worker, where the existing bounded `attempts: 3` retry (and, past that, the
 * queue's own recovery pass) already handles it. Swallowing it here would leave
 * the tenant with a delivered report nobody can ever re-read.
 *
 * Idempotent by construction: the id and the path are pure functions of
 * `reportSettingId` + `reportDate`, so N attempts converge on exactly one
 * object and one document.
 */
export class StoreReportUseCase {
  public constructor(
    private readonly reportRepository: ReportRepository,
    private readonly reportStorage: ReportStoragePort,
    private readonly now: () => Date = () => new Date()
  ) {}

  public async execute(input: StoreReportInput): Promise<StoredReport> {
    const reportId = buildReportId(input.reportSettingId, input.reportDate);
    const storagePath = buildReportStoragePath(input.companyId, input.reportSettingId, input.reportDate);
    const fileName = buildReportFileName(input.reportDate);

    await this.reportStorage.upload({
      storagePath,
      contentType: REPORT_CONTENT_TYPE,
      fileName,
      body: input.pdf
    });

    // Company-scoped read: a document belonging to another tenant reads as
    // absent, so a stray id can never leak one company's createdAt into
    // another's report. Cross-tenant collision is not reachable in any case —
    // `reportSettingId` identifies one report_settings document, which belongs
    // to exactly one company — but tenant isolation does not rest on that.
    const existing = await this.reportRepository.findById(input.companyId, reportId);

    // "On an idempotent retry, an existing report's createdAt is preserved."
    // The expiry follows from it rather than from the clock, so re-storing the
    // same report does not restart its 90 days.
    const createdAt = existing?.createdAt ?? this.now().toISOString();

    const report: StoredReport = {
      reportId,
      companyId: input.companyId,
      applicationId: input.applicationId,
      reportSettingId: input.reportSettingId,
      reportDate: input.reportDate,
      storagePath,
      fileName,
      contentType: REPORT_CONTENT_TYPE,
      fileSize: input.pdf.byteLength,
      createdAt,
      expiresAt: computeReportExpiry(createdAt)
    };

    await this.reportRepository.save(report);

    return report;
  }
}
