import type { ReportJobPayload } from "../entities/report-job.entity.js";

/**
 * - `ENQUEUED`  — a new job was queued.
 * - `RECOVERED` — a previous run for this report and date had permanently
 *                 failed and was re-queued (see ReportQueuePort).
 * - `DUPLICATE` — a job for this report and date is already queued, running or
 *                 completed, so nothing was added.
 */
export type ReportEnqueueStatus = "ENQUEUED" | "RECOVERED" | "DUPLICATE";

export interface ReportEnqueueResult {
  status: ReportEnqueueStatus;
  jobId: string;
}

/**
 * The "Enqueue Report Job" step of the M16 scheduler flow. Keeps BullMQ (and
 * therefore Redis) out of the application layer entirely: the scheduling use
 * case knows only that a payload can be handed to a queue, and what became of
 * it.
 *
 * Implementations must be idempotent per report setting and report date: a
 * report that is queued, running or already completed is reported as
 * `DUPLICATE` rather than queued twice. A run that exhausted its retries may be
 * recovered later, but never so eagerly that it becomes a retry loop.
 */
export interface ReportQueuePort {
  enqueue(payload: ReportJobPayload): Promise<ReportEnqueueResult>;
}
