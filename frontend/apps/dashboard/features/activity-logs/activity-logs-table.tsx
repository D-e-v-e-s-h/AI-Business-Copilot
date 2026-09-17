"use client";

import { Badge, Table, tokens, type TableColumn } from "@copilot/ui";
import type { ActivityLog } from "@copilot/types";

import { ActivityLogMetadataCell } from "./activity-log-metadata";
import { ActorLabel } from "./actor-label";

/**
 * One page of activity.
 *
 * Presentational: the query, the filters and the paging live in the workspace,
 * so this renders what it is given. There is no sortable header and no ordering
 * control, because the backend defines neither - it returns newest first and
 * takes no ordering parameter, so a header that appeared to sort would be a
 * control that does nothing.
 *
 * `status` is coloured, unlike Milestone 47's analytics status, because this
 * vocabulary is closed: the backend validates it against SUCCESS and FAILURE,
 * so there is no third value whose meaning would have to be guessed. `action`
 * and `resource` stay neutral - they are categories, not outcomes.
 */
export interface ActivityLogsTableProps {
  logs: ActivityLog[];
  emptyMessage: string;
}

export const ActivityLogsTable = ({ logs, emptyMessage }: ActivityLogsTableProps) => {
  const columns: Array<TableColumn<ActivityLog>> = [
    {
      key: "createdAt",
      header: "When",
      // Stored as a full ISO-8601 UTC timestamp and shown in the reader's own
      // zone, which is the one they can compare against their own day. The
      // date filters remain UTC calendar days, as the backend defines them.
      render: (log) => new Date(log.createdAt).toLocaleString()
    },
    {
      key: "userId",
      header: "Actor",
      render: (log) => <ActorLabel userId={log.userId} />
    },
    {
      key: "action",
      header: "Action",
      render: (log) => <Badge tone="neutral">{log.action}</Badge>
    },
    {
      key: "resource",
      header: "Resource",
      render: (log) => log.resource
    },
    {
      key: "resourceId",
      header: "Resource ID",
      render: (log) => <span style={{ wordBreak: "break-word" }}>{log.resourceId}</span>
    },
    {
      key: "status",
      header: "Status",
      render: (log) => <Badge tone={log.status === "SUCCESS" ? "success" : "danger"}>{log.status}</Badge>
    },
    {
      key: "metadata",
      header: "Details",
      render: (log) => (
        <ActivityLogMetadataCell
          metadata={log.metadata}
          label={`${log.action} ${log.resource} ${log.resourceId}`}
        />
      )
    }
  ];

  return (
    <div style={{ overflowX: "auto", fontFamily: tokens.font.family }}>
      <Table columns={columns} rows={logs} rowKey={(log) => log.activityLogId} emptyMessage={emptyMessage} />
    </div>
  );
};
