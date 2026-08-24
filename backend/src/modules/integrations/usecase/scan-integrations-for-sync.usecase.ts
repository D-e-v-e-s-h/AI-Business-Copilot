import type { Integration } from "../domain/entities/integration.entity.js";
import type { SwaggerSyncJobPayload } from "../domain/entities/swagger-sync-job.entity.js";
import type { SwaggerSyncQueuePort } from "../domain/ports/swagger-sync-queue.js";

/**
 * The "Get All Syncable Integrations" step, shaped like
 * `ListSyncableIntegrationsUseCase.execute`.
 *
 * Deliberately company-unscoped: the scheduler has no JWT and no companyId, so
 * it cannot ask "which of my company's integrations need syncing". This is the
 * one integration query that crosses tenants, it is never reachable from a REST
 * route, and every returned integration still carries its own companyId — which
 * is what the downstream job re-validates before anything is fetched or written.
 */
export interface SyncableIntegrationsPort {
  execute(): Promise<Integration[]>;
}

/**
 * One integration that could not be queued. Identifiers and a reason only —
 * never a credential, a Swagger URL or a document — so the scan result is safe
 * to log verbatim.
 */
export interface SwaggerSyncScheduleFailure {
  companyId: string;
  integrationId: string;
  reason: string;
}

export interface ScanIntegrationsForSyncResult {
  /** Syncable integrations examined in this scan. */
  scanned: number;
  /** Integrations newly queued for synchronization. */
  enqueued: number;
  /** Integrations already queued for this scheduling window. */
  duplicates: number;
  /** Integrations whose enqueue attempt failed; the next tick retries them. */
  failed: number;
  /** One entry per failure, for the caller to log. */
  failures: SwaggerSyncScheduleFailure[];
}

const failureReason = (error: unknown): string => (error instanceof Error ? error.message : "Unknown queueing error.");

/**
 * Cron Job → Get All Syncable Integrations (ACTIVE + FAILED) → enqueue one
 * sync job per integration.
 *
 * This is pure application logic: the clock is injected and the queue is a
 * port, so nothing here depends on BullMQ, Redis, Firestore or a cron library.
 *
 * The cross-tenant read is confined to the port above; this use case never
 * mixes tenants, because each integration is enqueued with its own companyId
 * and is re-read tenant-scoped before it is synchronized.
 *
 * Unlike the report scheduler there is no per-integration due check — the
 * architecture defines no per-integration schedule field, so the global cron
 * cadence *is* the schedule and every syncable integration is queued on every
 * cycle.
 */
export class ScanIntegrationsForSyncUseCase {
  public constructor(
    private readonly syncableIntegrations: SyncableIntegrationsPort,
    private readonly swaggerSyncQueue: SwaggerSyncQueuePort
  ) {}

  public async execute(now: Date = new Date()): Promise<ScanIntegrationsForSyncResult> {
    const integrations = await this.syncableIntegrations.execute();

    const result: ScanIntegrationsForSyncResult = {
      scanned: integrations.length,
      enqueued: 0,
      duplicates: 0,
      failed: 0,
      failures: []
    };

    for (const integration of integrations) {
      const payload: SwaggerSyncJobPayload = {
        companyId: integration.companyId,
        integrationId: integration.integrationId
      };

      // One tenant's queue failure must not stop the rest of the scan; the
      // scheduler runs again on the next cycle and the deterministic job id
      // keeps a retry from producing a second job. The failure is recorded
      // (never swallowed) so the caller can log it.
      try {
        const enqueue = await this.swaggerSyncQueue.enqueue(payload, now);

        if (enqueue.status === "ENQUEUED") {
          result.enqueued += 1;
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
