import { isStoredReportExpired, type StoredReport } from "../domain/entities/stored-report.entity.js";
import type { ReportStoragePort } from "../domain/ports/report-storage.js";
import type { ReportRepository } from "../domain/repository/report.repository.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";

export type DownloadReportResult = {
  report: StoredReport;
  pdf: Buffer;
};

/**
 * `GET /api/reports/:reportId` — "The backend verifies company ownership before
 * streaming the PDF."
 *
 * Three ways to answer 404, deliberately indistinguishable to the caller:
 *
 *  - no such report;
 *  - a report belonging to another company (the repository is company-scoped,
 *    so it reads as absent — a 403 would confirm that the id exists, which is
 *    itself a cross-tenant disclosure);
 *  - a report whose `expiresAt` has passed, because "Report APIs exclude
 *    reports whose expiresAt has passed" and a Firestore TTL deletion can lag
 *    the expiry by up to a day;
 *  - and the object being gone from Cloud Storage, which the 90-day lifecycle
 *    rule causes independently of the TTL policy.
 *
 * The 404 travels as an ordinary `AppError`, so it reaches the client through
 * the standard `{success, message, data}` envelope. Only the *success* path is
 * exempt from that envelope, and it is the controller that departs from it.
 */
export class DownloadReportUseCase {
  public constructor(
    private readonly reportRepository: ReportRepository,
    private readonly reportStorage: ReportStoragePort,
    private readonly now: () => Date = () => new Date()
  ) {}

  public async execute(companyId: string, reportId: string): Promise<DownloadReportResult> {
    const report = await this.reportRepository.findById(companyId, reportId);

    if (!report || isStoredReportExpired(report, this.now())) {
      throw new AppError(`Report "${reportId}" was not found.`, 404, ERROR_CODES.NOT_FOUND);
    }

    const pdf = await this.reportStorage.download(report.storagePath);

    if (!pdf) {
      throw new AppError(`Report "${reportId}" is no longer available.`, 404, ERROR_CODES.NOT_FOUND);
    }

    return { report, pdf };
  }
}
