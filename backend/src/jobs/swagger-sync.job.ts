import type { Worker } from "bullmq";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import {
  closeSwaggerSyncQueues,
  createSwaggerSyncSchedulerWorker,
  createSwaggerSyncWorker,
  getSwaggerSyncSchedulerQueue
} from "../infrastructure/queue/client.js";
import {
  createSwaggerSyncJobProcessor,
  createSwaggerSyncSchedulerProcessor,
  SWAGGER_SYNC_CRON,
  SWAGGER_SYNC_SCHEDULER_ID,
  SWAGGER_SYNC_SCHEDULER_JOB_NAME
} from "../infrastructure/queue/swagger-sync-queue.js";

let workers: Worker[] = [];

/**
 * The integrations composition root is reached through a runtime import, never
 * a static one — the same pattern `report.job.ts` and the authorization
 * middleware use. Starting the application therefore wires queues and workers
 * only; Firestore, the credential cipher and Redis are built the first time a
 * job actually needs them, and a problem there fails that job rather than the
 * API.
 */
const integrationsModule = () => import("../modules/integrations/index.js");

/**
 * Milestone 18 background processing —
 * Architecture_Design.excalidraw "Swagger Change Detection Flow Diagram":
 *
 *   BullMQ job scheduler (cron, every 6 hours)
 *     → ScanIntegrationsForSyncUseCase  (all syncable integrations → enqueue)
 *     → swagger-sync queue
 *     → RunSwaggerSyncJobUseCase → SwaggerSyncUseCase
 *
 * The recurring tick is a BullMQ job scheduler rather than an in-process timer,
 * so a fleet of application instances produces one scan per cycle in total
 * instead of one per instance.
 */
export const startSwaggerSyncJobs = async (): Promise<void> => {
  if (workers.length > 0) {
    return;
  }

  // Upsert, not add: restarting the process re-registers the same schedule id
  // instead of accumulating duplicate repeat schedules.
  await getSwaggerSyncSchedulerQueue().upsertJobScheduler(
    SWAGGER_SYNC_SCHEDULER_ID,
    { pattern: SWAGGER_SYNC_CRON },
    { name: SWAGGER_SYNC_SCHEDULER_JOB_NAME }
  );

  workers = [
    createSwaggerSyncSchedulerWorker(
      createSwaggerSyncSchedulerProcessor(async () => (await integrationsModule()).getScanIntegrationsForSyncUseCase())
    ),
    createSwaggerSyncWorker(
      createSwaggerSyncJobProcessor(async () => (await integrationsModule()).getRunSwaggerSyncJobUseCase()),
      env.SWAGGER_SYNC_WORKER_CONCURRENCY
    )
  ];

  for (const worker of workers) {
    worker.on("failed", (job, error) => {
      // A job that has exhausted its bounded attempts is logged and dropped.
      // The integration has already been marked FAILED by the sync use case,
      // and the next 6-hour cycle queues it again under a fresh window id.
      logger.error("Swagger sync job failed.", { jobId: job?.id ?? "unknown", errorMessage: error.message });
    });

    // BullMQ surfaces infrastructure problems (a dropped Redis connection, a
    // failed lock renewal) as 'error'. Logging them keeps a queue outage
    // visible instead of silent.
    worker.on("error", (error) => {
      logger.error("Swagger sync worker error.", { errorMessage: error.message });
    });
  }
};

export const stopSwaggerSyncJobs = async (): Promise<void> => {
  await Promise.all(workers.map(async (worker) => worker.close()));
  workers = [];

  await closeSwaggerSyncQueues();
};
