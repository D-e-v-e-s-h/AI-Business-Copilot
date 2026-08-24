import type { SwaggerSyncJobPayload } from "../entities/swagger-sync-job.entity.js";

/**
 * - `ENQUEUED`  — a new sync job was queued for this integration and window.
 * - `DUPLICATE` — a job for this integration and window already exists (queued,
 *                 running, completed or failed), so nothing was added.
 *
 * There is deliberately no `RECOVERED` status, unlike the report queue. A
 * report that permanently failed would otherwise cost the tenant a whole day,
 * which is why Milestone 16 replaces such a job after a cooldown; a Swagger
 * sync's next window is at most 6 hours away, the integration is already
 * visibly marked FAILED in the meantime, and the job's own bounded retries
 * cover transient failures — so recovery would add a mechanism with nothing
 * left to fix.
 */
export type SwaggerSyncEnqueueStatus = "ENQUEUED" | "DUPLICATE";

export interface SwaggerSyncEnqueueResult {
  status: SwaggerSyncEnqueueStatus;
  jobId: string;
}

/**
 * The "enqueue sync job" step of the Milestone 18 scheduler flow. Keeps BullMQ
 * (and therefore Redis) out of the application layer entirely: the scanning use
 * case knows only that a payload can be handed to a queue, and what became of
 * it.
 *
 * `now` is passed explicitly rather than read from the clock inside the
 * adapter, so the job id's scheduling window is derived from the same injected
 * clock the scan uses — which keeps the whole path deterministic under test.
 *
 * Implementations must be idempotent per integration and scheduling window.
 */
export interface SwaggerSyncQueuePort {
  enqueue(payload: SwaggerSyncJobPayload, now: Date): Promise<SwaggerSyncEnqueueResult>;
}
