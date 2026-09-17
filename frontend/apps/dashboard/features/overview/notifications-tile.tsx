"use client";

import { OVERVIEW_COUNT_LIMIT } from "../../hooks/use-dashboard-overview";
import { useNotifications } from "../../hooks/use-notifications";
import { resolveTileState } from "./overview-states";
import { OverviewTile } from "./overview-tile";
import { Stat, StatRow } from "./stat";

/**
 * The only true server-side aggregate in the system.
 *
 * `unreadCount` is computed by the backend over the whole collection and sits
 * outside `pagination`, so it does not track the page or the `isRead` filter -
 * which is exactly why one row is enough to read it. The row itself is
 * discarded; nothing here renders a notification.
 *
 * Scoped to the signed-in user by the backend from the verified token. No
 * `userId` is sent, and none would be honoured.
 */
export const NotificationsTile = () => {
  const query = useNotifications({ page: 1, limit: OVERVIEW_COUNT_LIMIT });

  const state = resolveTileState([query]);
  const data = query.data;

  return (
    <OverviewTile
      title="Notifications"
      description="Your unread messages from the Copilot."
      permission="notification:view"
      href="/notifications"
      linkLabel="Open notifications"
      state={state}
    >
      <StatRow>
        <Stat label="Unread" value={data?.unreadCount ?? null} />
        <Stat label="Total" value={data?.pagination.total ?? null} />
      </StatRow>
    </OverviewTile>
  );
};
