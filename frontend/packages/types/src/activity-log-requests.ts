/**
 * Request shapes for the Activity Log APIs, mirroring the backend's Zod DTO
 * exactly. That DTO is `.strict()`, so an extra parameter is a 400 rather than
 * one quietly ignored - which is why this is modelled rather than left as a
 * loose record.
 *
 * Note what is *not* here. There is no `companyId`: the backend takes it from
 * the verified token on every read, and sending one is a validation error, not
 * a wider scope. There is no ordering parameter and no free-text search either
 * - the backend defines neither, and inventing one here would produce a request
 * it rejects.
 */

import type { ActivityAction, ActivityResource } from "./activity-log";

/**
 * `GET /api/activity-logs`. Every filter is optional and they combine, which is
 * the frozen contract's own wording ("These can also be combined").
 *
 * Omit a filter to drop it. The DTO rejects an empty `userId` and a malformed
 * `from`, so "no filter" has to mean "no parameter" rather than an empty one.
 */
export interface ListActivityLogsQuery {
  /** Narrows *within* the caller's company; it never widens scope. */
  userId?: string;
  action?: ActivityAction;
  resource?: ActivityResource;
  /** `YYYY-MM-DD`. Inclusive of the whole day, in UTC, like `to`. */
  from?: string;
  to?: string;
  /** Defaults to 1 at the backend. */
  page?: number;
  /** 1-100, defaults to 20 at the backend. */
  limit?: number;
}
