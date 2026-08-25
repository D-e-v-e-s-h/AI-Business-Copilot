import type { ActivityAction, ActivityResource, ActivityStatus } from "../entities/activity-log.entity.js";

/**
 * What a business operation hands to the audit trail. Deliberately narrower
 * than the stored entity: `activityLogId` and `createdAt` belong to the
 * recorder, and `status` defaults to SUCCESS because every Milestone 20 trigger
 * logs only after its operation has already succeeded.
 *
 * `metadata` is `Record<string, unknown>` rather than the sanitized type so a
 * call site never has to pre-shape it — `RecordActivityUseCase` sanitizes it
 * (decision D4). Never put credentials, tokens, raw API responses, message
 * content or request bodies here; the sanitizer is a backstop, not a licence.
 */
export type ActivityLogRecord = {
  companyId: string;
  /** The acting user, or SYSTEM_ACTOR_USER_ID for scheduler-initiated activity. */
  userId: string;
  action: ActivityAction;
  resource: ActivityResource;
  resourceId: string;
  status?: ActivityStatus;
  metadata?: Record<string, unknown>;
};

/**
 * The internal write port other modules depend on (Milestone 20). Kept as one
 * interface rather than a per-consumer structural copy — unlike the lookup
 * ports, this one carries a shared vocabulary (`action`/`resource`), and three
 * private copies of an enum are three chances for the audit trail to disagree
 * with itself.
 *
 * **`record` never rejects** (decision D5). Failure isolation lives in the
 * implementation, once, so no trigger site needs a `try`/`catch` and no future
 * one can forget: a business operation that has already succeeded must never be
 * failed or rolled back because Firestore could not store its audit entry.
 */
export interface ActivityLogger {
  record(entry: ActivityLogRecord): Promise<void>;
}
