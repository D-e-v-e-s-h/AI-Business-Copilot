import type { Worker } from "bullmq";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import {
  createReportSchedulerWorker,
  createReportWorker,
  closeReportQueues,
  getReportSchedulerQueue
} from "../infrastructure/queue/client.js";
import {
  createReportJobProcessor,
  createReportSchedulerProcessor,
  REPORT_SCHEDULER_CRON,
  REPORT_SCHEDULER_ID,
  REPORT_SCHEDULER_JOB_NAME
} from "../infrastructure/queue/report-queue.js";

let workers: Worker[] = [];

/**
 * The Reports composition root is reached through a runtime import, never a
 * static one — the same pattern the authorization middleware uses. Starting the
 * application therefore wires queues and workers only; the report-generation
 * graph (chart canvas, PDFKit, OpenAI, Firestore, tool execution) is built the
 * first time a job actually needs it, and a problem there fails that job rather
 * than the API.
 */
const reportsModule = () => import("../modules/reports/index.js");

/**
 * Milestone 16 background processing:
 *
 *   BullMQ job scheduler (cron, every minute)
 *     → ScheduleDueReportsUseCase   (active settings → due check → enqueue)
 *     → report-generation queue
 *     → RunReportJobUseCase → GenerateReportUseCase (M15)
 *
 * The recurring tick is a BullMQ job scheduler rather than an in-process timer,
 * so a fleet of application instances produces one scan per minute in total
 * instead of one per instance.
 *
 * Only report scheduling is wired here. `analytics.job.ts` and `cleanup.job.ts`
 * appear in the architecture's directory tree but no behaviour is defined for
 * them anywhere, so they are not invented.
 */
export const startReportJobs = async (): Promise<void> => {
  if (workers.length > 0) {
    return;
  }

  // Upsert, not add: restarting the process re-registers the same schedule id
  // instead of accumulating duplicate repeat schedules.
  await getReportSchedulerQueue().upsertJobScheduler(
    REPORT_SCHEDULER_ID,
    { pattern: REPORT_SCHEDULER_CRON },
    { name: REPORT_SCHEDULER_JOB_NAME }
  );

  workers = [
    createReportSchedulerWorker(
      createReportSchedulerProcessor(async () => (await reportsModule()).getScheduleDueReportsUseCase())
    ),
    createReportWorker(
      createReportJobProcessor(async () => (await reportsModule()).getRunReportJobUseCase()),
      env.REPORT_WORKER_CONCURRENCY
    )
  ];

  for (const worker of workers) {
    worker.on("failed", (job, error) => {
      // A job that has exhausted its bounded attempts is logged and dropped.
      // The scheduler may re-queue that report later (see the recovery cooldown
      // in report-queue.ts), and the next report date always queues afresh.
      logger.error("Report job failed.", { jobId: job?.id ?? "unknown", errorMessage: error.message });
    });

    // BullMQ surfaces infrastructure problems (a dropped Redis connection, a
    // failed lock renewal) as 'error'. Logging them keeps a queue outage
    // visible instead of silent.
    worker.on("error", (error) => {
      logger.error("Report worker error.", { errorMessage: error.message });
    });
  }
};

export const stopReportJobs = async (): Promise<void> => {
  await Promise.all(workers.map(async (worker) => worker.close()));
  workers = [];

  await closeReportQueues();
};
