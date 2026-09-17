"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import type { ApiPaginatedResponse, Application, IntegrationStatus } from "@copilot/types";

import { MAX_PAGE_SIZE, useApplications } from "./use-applications";

/**
 * The Dashboard Overview's request plan, in one place.
 *
 * Every hook below is one of the section hooks the other eight sections already
 * use, called with a different query. Nothing here reaches a new route, and
 * nothing here defines a new cache key space: the overview's requests land in
 * the same `queryKeys` namespaces as the sections they summarise, so the
 * mutations those sections already own - creating an application, activating
 * one, marking a notification read - invalidate these counts for free.
 *
 * There is no summary endpoint. The backend defines none, and none was added,
 * so every number on the overview is a `pagination.total` (or notifications'
 * `unreadCount`) that a real listing route returned for a real query. No total
 * is summed, averaged or otherwise derived from rows on a page.
 */

/**
 * Count queries ask for one row, not none: `limit` is `min(1)` in every list
 * DTO, so `limit=0` is a 400. The row that comes back is discarded - only the
 * `pagination` block is read.
 */
export const OVERVIEW_COUNT_LIMIT = 1;

/** How many rows each "recent" tile shows. Well inside every route's cap of 100. */
export const OVERVIEW_RECENT_LIMIT = 5;

export type ApplicationCountQuery = UseQueryResult<ApiPaginatedResponse<Application>>;

export interface ApplicationStatusCount {
  status: IntegrationStatus;
  query: ApplicationCountQuery;
}

export interface ApplicationCounts {
  /** Unfiltered, so the headline figure is the backend's own total rather than a sum. */
  total: ApplicationCountQuery;
  byStatus: ApplicationStatusCount[];
}

const COUNTED_STATUSES = ["PENDING", "ACTIVE", "INACTIVE", "FAILED"] as const satisfies readonly IntegrationStatus[];

/**
 * Fails to compile if a status joins the frozen enum without being displayed
 * here. A silent gap would show four counts beside a total they no longer
 * account for, and the reader has no way to tell which one is wrong.
 *
 * It guards the display order. The queries behind it are guarded separately,
 * by the `Record<IntegrationStatus, …>` below - this alias alone would pass
 * while a status listed here had no request behind it.
 */
type AssertExhaustive<TUncovered extends never> = TUncovered;
export type UndisplayedIntegrationStatus = AssertExhaustive<
  Exclude<IntegrationStatus, (typeof COUNTED_STATUSES)[number]>
>;

/**
 * Five separate counts, because the backend counts what it is asked to count:
 * `GET /api/integrations` takes one optional `status` and answers with the
 * total for that filter. One request per status is the only way to read four
 * authoritative figures, and the unfiltered request is the only way to read the
 * headline without adding them up.
 *
 * The five hook calls are written out rather than mapped over: a hook may not
 * be called from a callback, and the order of calls has to be fixed across
 * renders. Only the assembly below is mapped.
 */
export const useApplicationCounts = (): ApplicationCounts => {
  const total = useApplications({ page: 1, limit: OVERVIEW_COUNT_LIMIT });
  const pending = useApplications({ page: 1, limit: OVERVIEW_COUNT_LIMIT, status: "PENDING" });
  const active = useApplications({ page: 1, limit: OVERVIEW_COUNT_LIMIT, status: "ACTIVE" });
  const inactive = useApplications({ page: 1, limit: OVERVIEW_COUNT_LIMIT, status: "INACTIVE" });
  const failed = useApplications({ page: 1, limit: OVERVIEW_COUNT_LIMIT, status: "FAILED" });

  /**
   * Keyed by status rather than listed, so the object itself is the second
   * half of the exhaustiveness check: a status added to the frozen enum leaves
   * a missing property here, and the file stops compiling until it has a
   * request of its own.
   */
  const byStatus: Record<IntegrationStatus, ApplicationCountQuery> = {
    PENDING: pending,
    ACTIVE: active,
    INACTIVE: inactive,
    FAILED: failed
  };

  return {
    total,
    byStatus: COUNTED_STATUSES.map((status) => ({ status, query: byStatus[status] }))
  };
};

/**
 * Resolves an `applicationId` to its name for the report and analytics rows,
 * which carry only the id.
 *
 * Best-effort on purpose. It is the same query - same key, same page size - that
 * the Reports and Analytics sections already run, so arriving from either page
 * costs nothing, and it is gated on `integration:view`, which a reader of those
 * tiles need not hold. When it is refused, empty or still loading, the resolver
 * answers with the id itself: a name is a convenience here, never a condition
 * for showing a row.
 */
export const useApplicationNames = (): ((applicationId: string) => string) => {
  const { data } = useApplications({ page: 1, limit: MAX_PAGE_SIZE });

  const names = new Map((data?.data ?? []).map((application) => [application.integrationId, application.applicationName]));

  return (applicationId: string) => names.get(applicationId) ?? applicationId;
};
