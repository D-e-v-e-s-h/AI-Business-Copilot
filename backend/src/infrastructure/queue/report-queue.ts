import { buildReportJobId, type ReportJobPayload } from "../../modules/reports/domain/entities/report-job.entity.js";
import type { ReportEnqueueResult, ReportQueuePort } from "../../modules/reports/domain/ports/report-queue.js";
import type { ScheduleDueReportsResult } from "../../modules/reports/usecase/schedule-due-reports.usecase.js";

export const REPORT_QUEUE_NAME = "report-generation";
export const REPORT_JOB_NAME = "generate-report";

export const REPORT_SCHEDULER_QUEUE_NAME = "report-scheduler";
export const REPORT_SCHEDULER_JOB_NAME = "scan-due-reports";
export const REPORT_SCHEDULER_ID = "report-scheduler-tick";
/** Every minute; the due check itself decides what is actually ready to run. */
export const REPORT_SCHEDULER_CRON = "* * * * *";

/**
 * One attempt plus two retries, matching the maximum retry budget the
 * architecture fixes elsewhere (Chapter 8, MAX_RETRIES = 2). Bounded by
 * construction — BullMQ stops after `attempts`, so there is no unbounded retry
 * loop.
 */
export const REPORT_JOB_ATTEMPTS = 3;
export const REPORT_JOB_BACKOFF_MS = 30_000;

/**
 * How long a permanently failed run keeps that report and date blocked before
 * the scheduler is allowed to queue it again.
 *
 * Without it, a report whose job exhausted its attempts would stay unrunnable
 * until the next local date purely because the failed job still holds the id;
 * with it, a longer outage is recovered on a later pass. One hour is far longer
 * than the worker's own bounded retry window (~90s), so recovery can never
 * become a tight retry loop: at most one recovery per report per hour.
 */
export const REPORT_JOB_RECOVERY_COOLDOWN_MS = 3_600_000;

/**
 * Finished jobs are the duplicate-prevention record: a completed job still
 * occupies its deterministic id, so a later tick on the same local date cannot
 * queue the report again. 48 hours covers a single report date in every
 * timezone with room to spare, and avoids adding a second persistence
 * mechanism purely for bookkeeping.
 */
export const REPORT_JOB_RETENTION_SECONDS = 172_800;

export interface ReportQueueJobOptions {
  jobId: string;
  attempts: number;
  backoff: { type: "exponential"; delay: number };
  removeOnComplete: { age: number };
  removeOnFail: { age: number };
}

/** The slice of a BullMQ Job this adapter inspects. */
export interface ReportQueueJob {
  getState(): Promise<string>;
  finishedOn?: number | null;
  remove(): Promise<unknown>;
}

/**
 * The slice of BullMQ's Queue this adapter uses, declared locally so tests can
 * inject a fake without a Redis server — the same narrow structural-client
 * pattern the Firestore and Redis repositories follow.
 */
export interface ReportQueueClient {
  getJob(jobId: string): Promise<ReportQueueJob | undefined | null>;
  add(name: string, data: ReportJobPayload, options: ReportQueueJobOptions): Promise<unknown>;
}

const jobOptions = (jobId: string): ReportQueueJobOptions => ({
  jobId,
  attempts: REPORT_JOB_ATTEMPTS,
  backoff: { type: "exponential", delay: REPORT_JOB_BACKOFF_MS },
  removeOnComplete: { age: REPORT_JOB_RETENTION_SECONDS },
  removeOnFail: { age: REPORT_JOB_RETENTION_SECONDS }
});

/**
 * BullMQ-backed ReportQueuePort.
 *
 * Duplicate prevention is BullMQ's own job-id uniqueness: the id is derived
 * from the report setting and report date, so the same report exists in the
 * queue only once, and BullMQ ignores an add for an id that already exists —
 * which also closes the race if two schedulers scan concurrently.
 *
 * The one case where an existing job does not block a new one is a run that
 * already exhausted its bounded retries: keeping that id reserved would mean a
 * transient outage silently costs the tenant the whole day's report. Such a job
 * is replaced — after a cooldown, and only while it is still in the failed
 * state — carrying the same payload, so the report date stays fixed and the
 * regenerated analytics snapshot remains the idempotent one for that date.
 * Queued, running and completed jobs are never touched.
 */
export class BullMqReportQueue implements ReportQueuePort {
  public constructor(private readonly queue: ReportQueueClient) {}

  public async enqueue(payload: ReportJobPayload): Promise<ReportEnqueueResult> {
    const jobId = buildReportJobId(payload);

    const existing = await this.queue.getJob(jobId);

    if (!existing) {
      await this.queue.add(REPORT_JOB_NAME, payload, jobOptions(jobId));

      return { status: "ENQUEUED", jobId };
    }

    if (!(await this.isRecoverable(existing))) {
      return { status: "DUPLICATE", jobId };
    }

    try {
      await existing.remove();
    } catch {
      // Another scheduler recovered it first, or a worker picked it up between
      // the state check and here. Either way a job for this report already
      // exists, so this pass adds nothing.
      return { status: "DUPLICATE", jobId };
    }

    await this.queue.add(REPORT_JOB_NAME, payload, jobOptions(jobId));

    return { status: "RECOVERED", jobId };
  }

  private async isRecoverable(job: ReportQueueJob): Promise<boolean> {
    if ((await job.getState()) !== "failed") {
      return false;
    }

    // A failed job always carries finishedOn; treating its absence as
    // "not yet recoverable" keeps an unexpected shape from turning into a
    // per-tick recovery loop.
    if (typeof job.finishedOn !== "number") {
      return false;
    }

    return Date.now() - job.finishedOn >= REPORT_JOB_RECOVERY_COOLDOWN_MS;
  }
}

export interface QueueJobLike {
  data: unknown;
}

interface ReportJobRunner {
  execute(jobData: unknown): Promise<{ status: "GENERATED" | "SKIPPED" }>;
}

interface DueReportScheduler {
  execute(now?: Date): Promise<ScheduleDueReportsResult>;
}

/** The console-shaped logger the rest of the backend already uses. */
export interface QueueLogger {
  info(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
}

/**
 * The worker processors, extracted from the BullMQ Worker wiring so the job
 * execution path is unit-testable with a plain object instead of a live queue.
 *
 * Each takes a *provider* rather than a use case: the report-generation graph
 * (charts, PDF, OpenAI, Firestore) is then built when a job is actually
 * processed, not when the application starts. All behaviour stays in the use
 * cases.
 */
export const createReportJobProcessor =
  (getRunReportJob: () => Promise<ReportJobRunner>) =>
  async (job: QueueJobLike): Promise<{ status: "GENERATED" | "SKIPPED" }> => {
    const runReportJob = await getRunReportJob();

    return runReportJob.execute(job.data);
  };

/**
 * Runs one scan and reports what happened. Reports that could not be queued are
 * logged individually — identifiers and a reason only, never credentials or
 * customer data — because the use case isolates those failures instead of
 * throwing, which would otherwise make them invisible. Quiet ticks log nothing.
 */
export const createReportSchedulerProcessor =
  (getScheduleDueReports: () => Promise<DueReportScheduler>, logger: QueueLogger = console) =>
  async (): Promise<ScheduleDueReportsResult> => {
    const scheduleDueReports = await getScheduleDueReports();
    const result = await scheduleDueReports.execute();

    for (const failure of result.failures) {
      logger.error("Report scheduling failed", {
        reportSettingId: failure.reportSettingId,
        companyId: failure.companyId,
        applicationId: failure.applicationId,
        reportDate: failure.reportDate,
        reason: failure.reason
      });
    }

    if (result.enqueued > 0 || result.recovered > 0 || result.failed > 0) {
      logger.info("Report scheduling scan complete", {
        scanned: result.scanned,
        enqueued: result.enqueued,
        recovered: result.recovered,
        duplicates: result.duplicates,
        failed: result.failed
      });
    }

    return result;
  };
