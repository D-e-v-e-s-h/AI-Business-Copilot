"use client";

import { Badge, Table, tokens, type TableColumn } from "@copilot/ui";
import type { Notification } from "@copilot/types";

import { NotificationActions } from "./notification-actions";
import { emptyMessageFor, type NotificationFilter } from "./notification-states";
import { RedirectLink } from "./redirect-link";

/**
 * One page of notifications.
 *
 * Presentational: the query, the filter and the paging live in the workspace, so
 * this renders what it is given. The read state is shown as a badge rather than
 * by row colour alone, which colour-blind readers and grayscale printouts both
 * need.
 */
export interface NotificationsListProps {
  notifications: Notification[];
  filter: NotificationFilter;
}

export const NotificationsList = ({ notifications, filter }: NotificationsListProps) => {
  const columns: Array<TableColumn<Notification>> = [
    {
      key: "type",
      header: "Type",
      render: (notification) => (
        <Badge tone={notification.type === "SUCCESS" ? "success" : "danger"}>{notification.type}</Badge>
      )
    },
    {
      key: "message",
      header: "Message",
      /**
       * Plain text, never Markdown and never HTML - the Milestone 45 rule. The
       * backend renders this string itself and bounds it, and this dashboard
       * does not interpret backend strings as markup.
       */
      render: (notification) => <span style={{ wordBreak: "break-word" }}>{notification.message}</span>
    },
    {
      key: "isRead",
      header: "State",
      render: (notification) => (
        <Badge tone={notification.isRead ? "neutral" : "success"}>{notification.isRead ? "READ" : "UNREAD"}</Badge>
      )
    },
    {
      key: "createdAt",
      header: "Received",
      render: (notification) => new Date(notification.createdAt).toLocaleString()
    },
    {
      key: "redirectPath",
      header: "Opens",
      // Renders nothing when there is no safe destination, which is every
      // notification except a generated report.
      render: (notification) => <RedirectLink redirectPath={notification.redirectPath} />
    },
    {
      key: "actions",
      header: "",
      render: (notification) => <NotificationActions notification={notification} />
    }
  ];

  return (
    <div style={{ overflowX: "auto", fontFamily: tokens.font.family }}>
      <Table
        columns={columns}
        rows={notifications}
        rowKey={(notification) => notification.notificationId}
        emptyMessage={emptyMessageFor(filter)}
      />
    </div>
  );
};
