/**
 * The queue payload for one scheduled Swagger sync.
 *
 * Identifiers only, by design — and deliberately narrower than the Milestone 16
 * report payload, because there is nothing else a sync needs. The Swagger URL,
 * the stored hash, the credentials and the document itself are all re-resolved
 * from Firestore at execution time through the tenant-scoped repository, so a
 * payload sitting in Redis is worthless on its own and no secret or customer
 * data ever enters the queue.
 */
export interface SwaggerSyncJobPayload {
  companyId: string;
  integrationId: string;
}

const SWAGGER_SYNC_JOB_PAYLOAD_FIELDS = ["companyId", "integrationId"] as const;

/**
 * The scheduling window, in milliseconds, that a job id is bucketed into.
 *
 * This must stay equal to the cron cadence (`SWAGGER_SYNC_CRON`, every 6 hours):
 * the bucket is what makes the id stable for exactly one sync cycle, so
 * repeated ticks — a fleet of instances scanning at once, a scheduler restart,
 * a retry of the scan itself — all compute the same id and BullMQ collapses
 * them into one job.
 */
export const SWAGGER_SYNC_BUCKET_MS = 21_600_000;

/**
 * Deterministic job id: one integration produces at most one sync job per
 * 6-hour window. BullMQ rejects a second job carrying an existing id, so this
 * is the whole duplicate-prevention mechanism — no extra bookkeeping
 * collection and no second persistence system, exactly as in Milestone 16.
 *
 * Milestone 16's id is keyed on a report *date* because a report is a per-day
 * artifact. A Swagger sync has no such natural unit, so the window index is
 * used instead: `floor(epochMs / SWAGGER_SYNC_BUCKET_MS)`.
 *
 * The id deliberately contains no colon — BullMQ rejects custom ids containing
 * ":" outside a legacy branch its own source marks for removal — and the
 * "swagger-sync-" prefix keeps it from ever being all-digits, which BullMQ
 * also rejects.
 */
export const buildSwaggerSyncJobId = (payload: SwaggerSyncJobPayload, now: Date): string =>
  `swagger-sync-${payload.integrationId}-${Math.floor(now.getTime() / SWAGGER_SYNC_BUCKET_MS)}`;

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

/**
 * Pure parse of an untrusted queue payload, mirroring `parseReportJobPayload`:
 * this runs inside a worker, not behind the HTTP validation middleware.
 *
 * Unknown fields are rejected rather than ignored, matching the project's
 * global strict-input stance. Here it also enforces the payload contract from
 * the other side — a job carrying anything beyond these two identifiers was not
 * written by this scheduler and is never processed, so a payload that somehow
 * arrived carrying a token or a Swagger document is refused outright.
 */
export const parseSwaggerSyncJobPayload = (value: unknown): SwaggerSyncJobPayload | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Record<string, unknown>;

  if (Object.keys(candidate).length !== SWAGGER_SYNC_JOB_PAYLOAD_FIELDS.length) {
    return null;
  }

  if (!SWAGGER_SYNC_JOB_PAYLOAD_FIELDS.every((field) => isNonEmptyString(candidate[field]))) {
    return null;
  }

  return {
    companyId: candidate.companyId as string,
    integrationId: candidate.integrationId as string
  };
};
