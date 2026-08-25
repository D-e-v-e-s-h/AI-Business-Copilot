import type {
  ActivityAction,
  ActivityLog,
  ActivityLogMetadata,
  ActivityResource,
  ActivityStatus
} from "../domain/entities/activity-log.entity.js";

/**
 * Unlike the Milestone 19 conversation/message DTOs, this one exposes `userId`
 * and `metadata`.
 *
 * `userId` is not an incidental ownership key here — it is *the* audit subject
 * and a documented filter (`GET /api/activity-logs?userId=usr_001`), so an
 * audit reader that could not see who acted would be useless. `companyId` is
 * exposed for the same reason Milestone 13's analytics response exposes it:
 * these are administrative read APIs, and the value is the caller's own
 * company, taken from their token.
 *
 * `metadata` is safe to return by construction — `sanitizeActivityMetadata`
 * bounds it and strips secret-shaped keys on the way in, and every trigger site
 * passes only field names, counts, identifiers and enum values (decision D4).
 * That is the difference from a message's `metadata`, which Milestone 19 hid
 * because it was unbounded debug state.
 */
export interface ActivityLogResponse {
  activityLogId: string;
  companyId: string;
  userId: string;
  action: ActivityAction;
  resource: ActivityResource;
  resourceId: string;
  status: ActivityStatus;
  metadata: ActivityLogMetadata;
  createdAt: string;
}

export const toActivityLogResponse = (activityLog: ActivityLog): ActivityLogResponse => ({
  activityLogId: activityLog.activityLogId,
  companyId: activityLog.companyId,
  userId: activityLog.userId,
  action: activityLog.action,
  resource: activityLog.resource,
  resourceId: activityLog.resourceId,
  status: activityLog.status,
  metadata: activityLog.metadata,
  createdAt: activityLog.createdAt
});
