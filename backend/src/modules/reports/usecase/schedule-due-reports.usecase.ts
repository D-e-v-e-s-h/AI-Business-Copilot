import type { ReportJobPayload } from "../domain/entities/report-job.entity.js";
import type { ActiveReportSettingsPort } from "../domain/ports/active-report-settings.js";
import type { ReportQueuePort } from "../domain/ports/report-queue.js";
import { isReportDue } from "../domain/services/report-schedule.service.js";

/**
 * One report that could not be queued. Identifiers and a reason only — never a
 * credential, a token or an API response — so the scan result is safe to log
 * verbatim.
 */
export interface ReportScheduleFailure {
  reportSettingId: string;
  companyId: string;
  applicationId: string;
  reportDate: string;
  reason: string;
}

export interface ScheduleDueReportsResult {
  /** Active settings examined in this scan. */
  scanned: number;
  /** Settings that were due and newly queued. */
  enqueued: number;
  /** Settings whose previous run had permanently failed and was re-queued. */
  recovered: number;
  /** Settings that were not due (disabled, before reportTime, unusable config). */
  notDue: number;
  /** Settings that were due but already queued, running or completed. */
  duplicates: number;
  /** Settings whose enqueue attempt failed; the next tick retries them. */
  failed: number;
  /** One entry per failure, for the caller to log. */
  failures: ReportScheduleFailure[];
}

const failureReason = (error: unknown): string =>
  error instanceof Error ? error.message : "Unknown queueing error.";

/**
 * Scheduler → Get Active Report Settings → check enabled/time/timezone/frequency
 * → Enqueue Report Job.
 *
 * This is the whole scheduling decision, and it is pure application logic: the
 * clock is injected, "due" is a pure domain function, and the queue is a port,
 * so nothing here depends on BullMQ, Redis, Firestore or a cron library.
 *
 * The cross-tenant read is confined to the port above; this use case never
 * mixes tenants, because each setting is enqueued with its own companyId and
 * applicationId and is re-validated tenant-scoped before generation.
 */
export class ScheduleDueReportsUseCase {
  public constructor(
    private readonly activeReportSettings: ActiveReportSettingsPort,
    private readonly reportQueue: ReportQueuePort
  ) {}

  public async execute(now: Date = new Date()): Promise<ScheduleDueReportsResult> {
    const settings = await this.activeReportSettings.execute();

    const result: ScheduleDueReportsResult = {
      scanned: settings.length,
      enqueued: 0,
      recovered: 0,
      notDue: 0,
      duplicates: 0,
      failed: 0,
      failures: []
    };

    for (const setting of settings) {
      const decision = isReportDue(setting, now);

      if (!decision.due) {
        result.notDue += 1;
        continue;
      }

      const payload: ReportJobPayload = {
        reportSettingId: setting.reportSettingId,
        companyId: setting.companyId,
        applicationId: setting.applicationId,
        reportDate: decision.reportDate
      };

      // One tenant's queue failure must not stop the rest of the scan; the
      // scheduler runs again on the next tick and the deterministic job id
      // keeps the retry from producing a second job. The failure is recorded
      // (never swallowed) so the caller can log it.
      try {
        const enqueue = await this.reportQueue.enqueue(payload);

        if (enqueue.status === "ENQUEUED") {
          result.enqueued += 1;
        } else if (enqueue.status === "RECOVERED") {
          result.recovered += 1;
        } else {
          result.duplicates += 1;
        }
      } catch (error: unknown) {
        result.failed += 1;
        result.failures.push({ ...payload, reason: failureReason(error) });
      }
    }

    return result;
  }
}
