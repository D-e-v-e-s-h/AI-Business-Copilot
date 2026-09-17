"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { ActivityLogListResponse, ListActivityLogsQuery } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useActivityLogsApi } from "./use-activity-logs-api";

/**
 * The read half of Activity Logs - and the whole of it. This section has no
 * mutations, because the backend exposes none: its API table defines two reads,
 * and logs are written by business operations through the internal
 * `ActivityLogger` port as they succeed.
 *
 * One hook, although the backend exposes two read routes. `GET
 * /api/activity-logs/:activityLogId` is covered by the shared API client and
 * tested there, but nothing in this dashboard mounts it: the listing carries
 * every field this section renders, including the metadata a row expands to
 * show, and a hook with no caller is a hook with no behaviour to be sure of.
 *
 * Unlike the notifications listing, this is a **company-wide administrative
 * read** rather than a per-user one: it is gated on `activity-log:view`, and
 * `userId` is a filter *within* the caller's company, never a scope.
 */

export const DEFAULT_ACTIVITY_LOG_PAGE_SIZE = 20;

/**
 * One page of the caller's company's activity.
 *
 * There is no polling, no timer, no WebSocket and no streaming here, and none
 * may be added: the architecture defines no push transport, and Milestones 44
 * and 49 settled the same question for chat and notifications. The page
 * refreshes when this query refetches - on navigation and on a manual refetch.
 */
export const useActivityLogs = (query: ListActivityLogsQuery): UseQueryResult<ActivityLogListResponse> => {
  const api = useActivityLogsApi();

  return useQuery({
    queryKey: queryKeys.activityLogs.list(query),
    queryFn: async () => api.list(query),
    // Keeps the previous page on screen while the next one loads, so paging
    // does not blank the table and jump the scroll position.
    placeholderData: (previous) => previous
  });
};
