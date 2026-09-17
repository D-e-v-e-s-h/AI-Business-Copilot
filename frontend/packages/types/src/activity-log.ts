/**
 * Mirrors `ActivityLogResponse` from `/api/activity-logs`.
 *
 * The three vocabularies below are the backend's own, and they are closed: its
 * DTO validates `action` and `resource` with `z.enum(...)`, so a value outside
 * them is a 400 naming the valid ones rather than an empty page. They are
 * declared `as const` here for exactly that reason - the filter controls are
 * rendered from these arrays, so a control can never offer a value the backend
 * would reject, and widening the backend's set is the only way to widen this
 * one.
 */

import type { ApiPaginatedResponse } from "./api";

/** The verb. Every value is reachable from one of the backend's own triggers. */
export const ACTIVITY_ACTIONS = ["CREATE", "UPDATE", "ACTIVATE", "DEACTIVATE", "GENERATE"] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/** The noun the action was performed on. */
export const ACTIVITY_RESOURCES = ["INTEGRATION", "TOOL", "REPORT_SETTINGS", "REPORT"] as const;
export type ActivityResource = (typeof ACTIVITY_RESOURCES)[number];

/**
 * `FAILURE` is declared because the backend declares it, not because anything
 * emits it today: every trigger records its log *after* the operation
 * succeeded, so a failed operation writes no document at all. A reader must
 * still render the value that arrives rather than assume the constant.
 */
export const ACTIVITY_STATUSES = ["SUCCESS", "FAILURE"] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

/**
 * The actor the backend records for activity no user initiated - the scheduled
 * report pipeline, which runs without a JWT.
 *
 * It is a reserved value rather than a real `userId`, and it can never collide
 * with one: a real id comes from the main application's token, and this string
 * is never written to a token. Compare against it before showing a `userId` as
 * a person.
 */
export const SYSTEM_ACTOR_USER_ID = "SYSTEM";

/**
 * Deliberately shallow, matching the backend's own bound: metadata is sanitised
 * on the way in - bounded in size, with secret-shaped keys stripped - and only
 * field names, counts, identifiers and enum values are ever written. There is
 * no nested object to render, and none may be assumed.
 */
export type ActivityLogMetadataValue = string | number | boolean | null | string[];
export type ActivityLogMetadata = Record<string, ActivityLogMetadataValue>;

export interface ActivityLog {
  activityLogId: string;
  /** The caller's own company, taken from their token by the backend. */
  companyId: string;
  /** The acting user, or `SYSTEM_ACTOR_USER_ID` for scheduler-initiated activity. */
  userId: string;
  action: ActivityAction;
  resource: ActivityResource;
  resourceId: string;
  status: ActivityStatus;
  metadata: ActivityLogMetadata;
  /** Full ISO-8601 UTC timestamp, unlike the `YYYY-MM-DD` filter bounds. */
  createdAt: string;
}

/** `GET /api/activity-logs` - the standard paginated envelope, with no sibling field. */
export type ActivityLogListResponse = ApiPaginatedResponse<ActivityLog>;
