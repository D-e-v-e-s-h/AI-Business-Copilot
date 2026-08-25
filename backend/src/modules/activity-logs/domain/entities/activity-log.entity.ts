/**
 * Architecture_Design.excalidraw "Collection 7: activity_logs" — "Stores
 * permanent audit logs for debugging and security". The field set below is the
 * Excalidraw's exactly (`activityLogId, companyId, userId, action, resource,
 * resourceId, status, metadata, createdAt`), which is authoritative over
 * PROJECT_CONTEXT.md Chapter 4's shorter three-field list, per the standing
 * Excalidraw-priority rule established in Milestone 8.
 */

/**
 * Milestone 20 decision D2: `action` is a controlled verb, not free text. The
 * set is derived from the Excalidraw's frozen trigger table rather than
 * invented — every value below is reachable from one of the six triggers this
 * milestone implements, and `UPDATE` is the value the Excalidraw itself uses in
 * its own query example (`GET /api/activity-logs?action=UPDATE`).
 */
export const ACTIVITY_ACTIONS = ["CREATE", "UPDATE", "ACTIVATE", "DEACTIVATE", "GENERATE"] as const;

export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/**
 * The noun the action was performed on. `INTEGRATION` and `REPORT_SETTINGS` are
 * the two values the Excalidraw's own query examples use; `TOOL` and `REPORT`
 * cover the remaining two triggers ("Tools Generated", "Report Generated").
 */
export const ACTIVITY_RESOURCES = ["INTEGRATION", "TOOL", "REPORT_SETTINGS", "REPORT"] as const;

export type ActivityResource = (typeof ACTIVITY_RESOURCES)[number];

/**
 * Milestone 20 emits only `SUCCESS`: every trigger site records the log *after*
 * its business operation has succeeded, so a failed operation produces no
 * document rather than a misleading one. `FAILURE` is declared because `status`
 * would otherwise be a constant masquerading as a field, and because a future
 * milestone recording attempted-but-failed operations must not have to widen
 * the stored vocabulary. (Milestone 18 handled `Integration.status = "FAILED"`
 * the same way: declared first, assigned later.)
 */
export const ACTIVITY_STATUSES = ["SUCCESS", "FAILURE"] as const;

export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

/**
 * The actor recorded for an operation that no user initiated.
 *
 * The frozen collection requires a `userId`, but "Report Generated" is driven by
 * the Milestone 16 scheduler, which has no JWT and no user — the same reason
 * `listEnabledAcrossCompanies()` exists. Rather than omit the field (which would
 * make an audit document structurally different from every other one) or invent
 * a user, system-initiated activity is attributed to this reserved value. It is
 * not a real userId and can never collide with one: the identity schema in
 * `auth.middleware.ts` takes `userId` from the main application's JWT, and this
 * value is never written to a token.
 */
export const SYSTEM_ACTOR_USER_ID = "SYSTEM";

/**
 * A metadata value that is safe to persist by construction (Milestone 20
 * decision D4). Deliberately shallow: nested objects have no bounded size and
 * no bounded key vocabulary, which is exactly how a raw API response or a
 * credential bag would get in.
 */
export type ActivityLogMetadataValue = string | number | boolean | null | string[];

export type ActivityLogMetadata = Record<string, ActivityLogMetadataValue>;

export type ActivityLog = {
  activityLogId: string;
  companyId: string;
  /** The acting user, or SYSTEM_ACTOR_USER_ID for scheduler-initiated activity. */
  userId: string;
  action: ActivityAction;
  resource: ActivityResource;
  resourceId: string;
  status: ActivityStatus;
  metadata: ActivityLogMetadata;
  createdAt: string;
};

export const isActivityAction = (value: string): value is ActivityAction =>
  (ACTIVITY_ACTIONS as readonly string[]).includes(value);

export const isActivityResource = (value: string): value is ActivityResource =>
  (ACTIVITY_RESOURCES as readonly string[]).includes(value);

export const isActivityStatus = (value: string): value is ActivityStatus =>
  (ACTIVITY_STATUSES as readonly string[]).includes(value);
