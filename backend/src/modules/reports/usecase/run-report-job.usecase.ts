import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import { parseReportJobPayload } from "../domain/entities/report-job.entity.js";
import type { ReportGeneratorPort } from "../domain/ports/report-generator.js";
import type { ReportSettingsLookupPort } from "../domain/ports/report-settings-lookup.js";

export interface RunReportJobResult {
  status: "GENERATED" | "SKIPPED";
  reportSettingId: string;
  companyId: string;
  applicationId: string;
  reportDate: string;
}

/**
 * BullMQ Worker → GenerateReportUseCase (M15) → Generated / Skipped.
 *
 * The worker runs without a request, without a JWT and without middleware, so
 * this use case re-establishes the guarantees a REST path would have given it:
 *
 *  - the payload is parsed and rejected unless it is exactly the four
 *    identifiers the scheduler writes;
 *  - the report setting is re-read through the company-scoped lookup (which
 *    raises 404 for another tenant's application), and the resolved
 *    reportSettingId must match the one queued — a job whose
 *    setting/application relationship no longer holds is never generated.
 *
 * Failures are thrown rather than swallowed so BullMQ's bounded retry applies.
 * Re-running is safe: M15's analytics snapshot is idempotent per application
 * and date, and the queued reportDate is fixed at scheduling time, so a retry
 * updates that day's document instead of creating a second one.
 */
export class RunReportJobUseCase {
  public constructor(
    private readonly reportSettingsLookup: ReportSettingsLookupPort,
    private readonly reportGenerator: ReportGeneratorPort
  ) {}

  public async execute(jobData: unknown): Promise<RunReportJobResult> {
    const payload = parseReportJobPayload(jobData);

    if (!payload) {
      throw new AppError("Report job payload is malformed.", 400, ERROR_CODES.VALIDATION_ERROR);
    }

    const settings = await this.reportSettingsLookup.execute(payload.companyId, payload.applicationId);

    if (settings.reportSettingId !== payload.reportSettingId) {
      throw new AppError(
        `Report setting "${payload.reportSettingId}" does not belong to application "${payload.applicationId}".`,
        404,
        ERROR_CODES.NOT_FOUND
      );
    }

    const generation = await this.reportGenerator.execute({
      companyId: payload.companyId,
      applicationId: payload.applicationId,
      date: payload.reportDate
    });

    return {
      status: generation.status,
      reportSettingId: payload.reportSettingId,
      companyId: payload.companyId,
      applicationId: payload.applicationId,
      reportDate: payload.reportDate
    };
  }
}
