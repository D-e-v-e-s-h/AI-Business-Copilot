"use client";

import { Badge, type TableColumn } from "@copilot/ui";
import type { ActivityLog } from "@copilot/types";

import { useActivityLogs } from "../../hooks/use-activity-logs";
import { OVERVIEW_RECENT_LIMIT } from "../../hooks/use-dashboard-overview";
import { ActorLabel } from "../activity-logs/actor-label";
import { resolveTileState } from "./overview-states";
import { OverviewTile } from "./overview-tile";
import { TileList } from "./tile-list";

/**
 * The five most recent recorded operations in this company.
 *
 * No filter is sent: the listing returns newest first, and the overview wants
 * the newest of everything. `from`/`to` exist and are not used - all-time is
 * what this milestone shows, and a window nobody asked for would be a metric
 * invented on the way to the screen.
 *
 * `ActorLabel` and the status colouring come from the Activity Logs section
 * rather than being written again here, so `SYSTEM` reads the same way on both
 * pages. `action` and `resource` stay neutral badges - they are categories, not
 * outcomes.
 */
const columns: Array<TableColumn<ActivityLog>> = [
  { key: "createdAt", header: "When", render: (log) => new Date(log.createdAt).toLocaleString() },
  { key: "userId", header: "Actor", render: (log) => <ActorLabel userId={log.userId} /> },
  { key: "action", header: "Action", render: (log) => <Badge tone="neutral">{log.action}</Badge> },
  { key: "resource", header: "Resource", render: (log) => log.resource },
  {
    key: "status",
    header: "Status",
    render: (log) => <Badge tone={log.status === "SUCCESS" ? "success" : "danger"}>{log.status}</Badge>
  }
];

export const RecentActivityTile = () => {
  const query = useActivityLogs({ page: 1, limit: OVERVIEW_RECENT_LIMIT });

  const state = resolveTileState([query]);
  const data = query.data;

  return (
    <OverviewTile
      title="Recent activity"
      description="The newest entries in your company's audit trail."
      permission="activity-log:view"
      href="/activity-logs"
      linkLabel="Open activity logs"
      state={state}
    >
      <TileList
        rows={data?.data ?? []}
        total={data?.pagination.total ?? 0}
        columns={columns}
        rowKey={(log) => log.activityLogId}
        emptyMessage="Nothing has been recorded yet."
        noun="entries"
      />
    </OverviewTile>
  );
};
