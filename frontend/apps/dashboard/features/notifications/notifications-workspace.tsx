"use client";

import { useState } from "react";
import { Card, tokens } from "@copilot/ui";

import { DEFAULT_NOTIFICATION_PAGE_SIZE, useNotifications } from "../../hooks/use-notifications";
import { BulkActions } from "./bulk-actions";
import { NotificationsError, type NotificationFilter } from "./notification-states";
import { NotificationsList } from "./notifications-list";
import { NotificationsPagination } from "./notifications-pagination";
import { UnreadSummary } from "./unread-summary";

/**
 * Notifications — the messages the Copilot addressed to the signed-in user.
 *
 * This section reads and clears; it never creates. The backend's trigger table
 * is labelled "Internal (Not Exposed)", so notifications are written by business
 * operations - a report generated, tools generated - through the internal
 * `Notifier` port.
 *
 * Every route here is scoped to the caller by the backend from the verified
 * token. No `userId` or `companyId` is sent from this page, and none would be
 * honoured: "all" can only ever mean this user's own notifications.
 *
 * The listing query lives here rather than in the list, because `unreadCount`
 * and `pagination` arrive together in one envelope and three children need
 * different parts of it.
 */

const filterLabelStyle = {
  display: "flex",
  alignItems: "center",
  gap: tokens.space(2),
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.textMuted
} as const;

const selectStyle = {
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text,
  background: tokens.color.background,
  padding: `${tokens.space(1)} ${tokens.space(2)}`,
  border: `1px solid ${tokens.color.border}`,
  borderRadius: tokens.radius.sm
} as const;

const isNotificationFilter = (value: string): value is NotificationFilter =>
  value === "any" || value === "unread" || value === "read";

export const NotificationsWorkspace = () => {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<NotificationFilter>("any");

  const { data, error, isPending, isFetching } = useNotifications({
    page,
    limit: DEFAULT_NOTIFICATION_PAGE_SIZE,
    // "any" sends no parameter at all - the DTO is strict and rejects an empty
    // one. `false` is a real filter and must survive as `isRead=false`.
    ...(filter === "any" ? {} : { isRead: filter === "read" })
  });

  /**
   * Deleting the last row of a page - or clearing the whole collection - would
   * otherwise leave the reader on a page that no longer exists, looking at an
   * empty table under a pager reading "Page 3 of 2".
   *
   * Corrected here, from the pagination the backend just returned, rather than
   * from the delete's own callback. TanStack drops a `mutate()` callback once
   * its component has unmounted (`hasListeners()`), and the row that deleted
   * itself is exactly the component the invalidation unmounts - so the step
   * back would have been dropped in precisely the case it exists for. It is
   * also not an effect: an effect runs after paint, which is the frame that
   * showed the empty page.
   */
  const lastPage = Math.max(data?.pagination.totalPages ?? 1, 1);

  if (data !== undefined && page > lastPage) {
    setPage(lastPage);
  }

  /** A filter change re-pages from the start; page 3 of one filter is rarely page 3 of another. */
  const changeFilter = (next: NotificationFilter): void => {
    setFilter(next);
    setPage(1);
  };

  return (
    <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
      <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>Notifications</h1>

      {error ? (
        <NotificationsError error={error} />
      ) : isPending ? (
        <Card description="Loading notifications…" />
      ) : (
        <Card>
          <div style={{ display: "grid", gap: tokens.space(4) }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: tokens.space(3)
              }}
            >
              <UnreadSummary unreadCount={data.unreadCount} />

              <BulkActions
                unreadCount={data.unreadCount}
                total={data.pagination.total}
                filter={filter}
                isFetching={isFetching}
              />
            </div>

            <label style={filterLabelStyle}>
              Show
              <select
                value={filter}
                disabled={isFetching}
                onChange={(event) => {
                  const next = event.target.value;

                  if (isNotificationFilter(next)) {
                    changeFilter(next);
                  }
                }}
                style={selectStyle}
              >
                <option value="any">All notifications</option>
                <option value="unread">Unread only</option>
                <option value="read">Read only</option>
              </select>
            </label>

            <NotificationsList notifications={data.data} filter={filter} />

            <NotificationsPagination
              page={page}
              pagination={data.pagination}
              isFetching={isFetching}
              onPageChange={setPage}
            />
          </div>
        </Card>
      )}
    </div>
  );
};
