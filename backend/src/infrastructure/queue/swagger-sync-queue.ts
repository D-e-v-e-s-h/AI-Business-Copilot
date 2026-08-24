import {
  buildSwaggerSyncJobId,
  type SwaggerSyncJobPayload
} from "../../modules/integrations/domain/entities/swagger-sync-job.entity.js";
import type {
  SwaggerSyncEnqueueResult,
  SwaggerSyncQueuePort
} from "../../modules/integrations/domain/ports/swagger-sync-queue.js";
import type { ScanIntegrationsForSyncResult } from "../../modules/integrations/usecase/scan-integrations-for-sync.usecase.js";
import type { SwaggerSyncResult } from "../../modules/integrations/usecase/swagger-sync.usecase.js";

export const SWAGGER_SYNC_QUEUE_NAME = "swagger-sync";
export const SWAGGER_SYNC_JOB_NAME = "sync-swagger";

export const SWAGGER_SYNC_SCHEDULER_QUEUE_NAME = "swagger-sync-scheduler";
export const SWAGGER_SYNC_SCHEDULER_JOB_NAME = "scan-syncable-integrations";
export const SWAGGER_SYNC_SCHEDULER_ID = "swagger-sync-scheduler-tick";

/**
 * Every 6 hours, on the hour. The architecture specifies only "Cron Job", so
 * the cadence is a deliberate operational choice: a Swagger document changes
 * when a customer deploys, which is a scale of hours rather than minutes, and
 * every cycle costs one outbound request to every customer's Swagger URL.
 *
 * This must stay aligned with `SWAGGER_SYNC_BUCKET_MS`, which turns the same
 * 6-hour window into the deterministic job id.
 */
export const SWAGGER_SYNC_CRON = "0 */6 * * *";

/**
 * One attempt plus two retries, matching the maximum retry budget the
 * architecture fixes elsewhere (Chapter 8, MAX_RETRIES = 2). Bounded by
 * construction — BullMQ stops after `attempts`, so there is no unbounded retry
 * loop.
 */
export const SWAGGER_SYNC_JOB_ATTEMPTS = 3;
export const SWAGGER_SYNC_JOB_BACKOFF_MS = 30_000;

/**
 * Finished jobs are the duplicate-prevention record: a completed (or failed)
 * job still occupies its deterministic id, so a later tick inside the same
 * 6-hour window cannot queue the same integration again. 24 hours covers a
 * window four times over, and avoids adding a second persistence mechanism
 * purely for bookkeeping.
 */
export const SWAGGER_SYNC_JOB_RETENTION_SECONDS = 86_400;

export interface SwaggerSyncQueueJobOptions {
  jobId: string;
  attempts: number;
  backoff: { type: "exponential"; delay: number };
  removeOnComplete: { age: number };
  removeOnFail: { age: number };
}

/**
 * The slice of BullMQ's Queue this adapter uses, declared locally so tests can
 * inject a fake without a Redis server — the same narrow structural-client
 * pattern the Firestore, Redis and report-queue adapters follow.
 */
export interface SwaggerSyncQueueClient {
  getJob(jobId: string): Promise<unknown | undefined | null>;
  add(name: string, data: SwaggerSyncJobPayload, options: SwaggerSyncQueueJobOptions): Promise<unknown>;
}

const jobOptions = (jobId: string): SwaggerSyncQueueJobOptions => ({
  jobId,
  attempts: SWAGGER_SYNC_JOB_ATTEMPTS,
  backoff: { type: "exponential", delay: SWAGGER_SYNC_JOB_BACKOFF_MS },
  removeOnComplete: { age: SWAGGER_SYNC_JOB_RETENTION_SECONDS },
  removeOnFail: { age: SWAGGER_SYNC_JOB_RETENTION_SECONDS }
});

/**
 * BullMQ-backed SwaggerSyncQueuePort.
 *
 * Duplicate prevention is BullMQ's own job-id uniqueness: the id is derived
 * from the integration and the 6-hour scheduling window, so the same sync
 * exists in the queue only once per cycle, and BullMQ ignores an add for an id
 * that already exists — which also closes the race if two schedulers scan
 * concurrently.
 *
 * Unlike the report queue there is no failed-job recovery branch: a job that
 * exhausted its retries keeps its id only until the next window (at most 6
 * hours), the integration is already visibly FAILED in the meantime, and the
 * next window's id differs — so the sync resumes on its own without a second
 * mechanism.
 */
export class BullMqSwaggerSyncQueue implements SwaggerSyncQueuePort {
  public constructor(private readonly queue: SwaggerSyncQueueClient) {}

  public async enqueue(payload: SwaggerSyncJobPayload, now: Date): Promise<SwaggerSyncEnqueueResult> {
    const jobId = buildSwaggerSyncJobId(payload, now);

    if (await this.queue.getJob(jobId)) {
      return { status: "DUPLICATE", jobId };
    }

    await this.queue.add(SWAGGER_SYNC_JOB_NAME, payload, jobOptions(jobId));

    return { status: "ENQUEUED", jobId };
  }
}

export interface SwaggerSyncQueueJobLike {
  data: unknown;
}

interface SwaggerSyncJobRunner {
  execute(jobData: unknown): Promise<SwaggerSyncResult>;
}

interface SyncableIntegrationScanner {
  execute(now?: Date): Promise<ScanIntegrationsForSyncResult>;
}

/** The console-shaped logger the rest of the backend already uses. */
export interface SwaggerSyncLogger {
  info(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
}

/**
 * The worker processors, extracted from the BullMQ Worker wiring so the job
 * execution path is unit-testable with a plain object instead of a live queue.
 *
 * Each takes a *provider* rather than a use case, so the integrations
 * composition root (Firestore, the credential cipher, Redis) is built when a
 * job is actually processed rather than when the application starts. All
 * behaviour stays in the use cases.
 */
export const createSwaggerSyncJobProcessor =
  (getRunSwaggerSyncJob: () => Promise<SwaggerSyncJobRunner>) =>
  async (job: SwaggerSyncQueueJobLike): Promise<SwaggerSyncResult> => {
    const runSwaggerSyncJob = await getRunSwaggerSyncJob();

    return runSwaggerSyncJob.execute(job.data);
  };

/**
 * Runs one scan and reports what happened. Integrations that could not be
 * queued are logged individually — identifiers and a reason only, never a
 * Swagger URL, a credential or a document — because the use case isolates those
 * failures instead of throwing, which would otherwise make them invisible.
 * Quiet cycles log nothing.
 */
export const createSwaggerSyncSchedulerProcessor =
  (getScanIntegrationsForSync: () => Promise<SyncableIntegrationScanner>, logger: SwaggerSyncLogger = console) =>
  async (): Promise<ScanIntegrationsForSyncResult> => {
    const scanIntegrationsForSync = await getScanIntegrationsForSync();
    const result = await scanIntegrationsForSync.execute();

    for (const failure of result.failures) {
      logger.error("Swagger sync scheduling failed", {
        companyId: failure.companyId,
        integrationId: failure.integrationId,
        reason: failure.reason
      });
    }

    if (result.enqueued > 0 || result.failed > 0) {
      logger.info("Swagger sync scan complete", {
        scanned: result.scanned,
        enqueued: result.enqueued,
        duplicates: result.duplicates,
        failed: result.failed
      });
    }

    return result;
  };
