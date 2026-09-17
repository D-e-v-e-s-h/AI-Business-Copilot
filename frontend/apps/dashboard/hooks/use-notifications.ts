"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { ListNotificationsQuery, NotificationListResponse } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useNotificationsApi } from "./use-notifications-api";

/**
 * The read half of Notifications.
 *
 * One hook, although the backend exposes two read routes. `GET /:notificationId`
 * is covered by the shared API client and tested there, but nothing in this
 * dashboard mounts it: the listing already carries every field this section
 * renders, and a hook with no caller is a hook with no behaviour to be sure of.
 *
 * It is scoped to the caller by the backend, from the verified JWT —
 * there is no user or company parameter on any notification route, and none is
 * passed. That is the difference from the activity-log listing, which is a
 * company-wide administrative read.
 */

export const DEFAULT_NOTIFICATION_PAGE_SIZE = 20;

/**
 * One page of the caller's notifications, plus the `unreadCount` for their whole
 * collection.
 *
 * There is no polling, no timer, no WebSocket and no streaming here, and none
 * may be added: the architecture defines no push transport, and Milestone 44
 * settled the same question for chat. The count refreshes when this query
 * refetches — on navigation, on a manual refetch, and after every mutation
 * invalidates it.
 */
export const useNotifications = (query: ListNotificationsQuery): UseQueryResult<NotificationListResponse> => {
  const api = useNotificationsApi();

  return useQuery({
    queryKey: queryKeys.notifications.list(query),
    queryFn: async () => api.list(query),
    // Keeps the previous page on screen while the next one loads, so paging
    // does not blank the table and jump the scroll position.
    placeholderData: (previous) => previous
  });
};
