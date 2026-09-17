import type { ActivityLog, ActivityLogListResponse, ListActivityLogsQuery } from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Activity Log APIs - the two routes the backend
 * already exposes, and nothing more. No endpoint is invented here.
 *
 * The module is read-only by construction, and that is the backend's shape
 * rather than this module's caution: its frozen API table defines two reads and
 * nothing else, and its trigger table shows logs being written by business
 * operations through the internal `ActivityLogger` port. There is no create,
 * no update and no delete route to call - an audit trail a client could write
 * to would not be one.
 *
 * Nothing here sends a `companyId`, and no method accepts one. The backend
 * applies the caller's company from the verified token on every read, and its
 * DTO is `.strict()`, so a `companyId` parameter would be a 400 rather than a
 * wider scope.
 */

const BASE_PATH = "/api/activity-logs";

export interface ActivityLogsApi {
  /**
   * The caller's company's activity, filtered and paged.
   *
   * `envelope` mode, because the pager is rendered from the `pagination` block
   * and unwrapping to `data` would discard it.
   *
   * A `from` later than `to` is a 400 `VALIDATION_ERROR` from the use case,
   * carrying the field `query.from` - the backend refuses the range rather than
   * answering with an empty page that reads like "nothing happened".
   */
  list(query?: ListActivityLogsQuery): Promise<ActivityLogListResponse>;
  /** 404 `NOT_FOUND` for an unknown id, and for another company's - they are indistinguishable by design. */
  get(activityLogId: string): Promise<ActivityLog>;
}

export const createActivityLogsApi = (client: ApiClient): ActivityLogsApi => ({
  list: async (query = {}) =>
    client.request<ActivityLogListResponse>(BASE_PATH, {
      expect: "envelope",
      query: {
        // Undefined is dropped by the client, so an unspecified filter sends no
        // parameter at all rather than an empty one the strict DTO would
        // reject: `userId` is validated as non-empty after trimming, and
        // `from`/`to` as real `YYYY-MM-DD` dates.
        userId: query.userId,
        action: query.action,
        resource: query.resource,
        from: query.from,
        to: query.to,
        page: query.page,
        limit: query.limit
      }
    }),

  get: async (activityLogId) => client.request<ActivityLog>(`${BASE_PATH}/${encodeURIComponent(activityLogId)}`)
});
