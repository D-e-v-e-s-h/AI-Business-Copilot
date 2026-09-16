"use client";

import { Badge, Button, Table, tokens, type TableColumn } from "@copilot/ui";
import type { Analytics } from "@copilot/types";

/**
 * The snapshot table both listings render. It takes rows and a selection
 * handler and holds no query of its own, so the same table serves the paginated
 * company-wide listing and the per-application one.
 *
 * `status` is shown as a neutral badge carrying whatever string arrived. The
 * architecture defines no enum for it — the collection example shows
 * "COMPLETED" and nothing anywhere states the full set — so colouring it would
 * mean inventing a meaning for values this dashboard has never seen.
 */

const summaryPreview = (summary: string, limit = 90): string => {
  const text = summary.trim().replace(/\s+/g, " ");

  if (text === "") {
    return "—";
  }

  return text.length <= limit ? text : `${text.slice(0, limit).trimEnd()}…`;
};

export interface AnalyticsTableProps {
  rows: Analytics[];
  /** Resolves an applicationId to its name; falls back to the id. */
  applicationName: (applicationId: string) => string;
  /** Hidden in the per-application view, where every row is the same application. */
  showApplication?: boolean;
  onSelect: (snapshot: Analytics) => void;
  emptyMessage: string;
}

export const AnalyticsTable = ({
  rows,
  applicationName,
  showApplication = true,
  onSelect,
  emptyMessage
}: AnalyticsTableProps) => {
  const columns: Array<TableColumn<Analytics>> = [
    { key: "date", header: "Date", render: (snapshot) => snapshot.date },
    ...(showApplication
      ? [
          {
            key: "applicationId",
            header: "Application",
            render: (snapshot: Analytics) => applicationName(snapshot.applicationId)
          }
        ]
      : []),
    {
      key: "metrics",
      header: "Metrics",
      render: (snapshot) => `${snapshot.metrics.length}`
    },
    {
      key: "aiSummary",
      header: "Summary",
      render: (snapshot) => (
        <span style={{ color: tokens.color.textMuted }}>{summaryPreview(snapshot.aiSummary)}</span>
      )
    },
    { key: "status", header: "Status", render: (snapshot) => <Badge>{snapshot.status}</Badge> },
    {
      key: "open",
      header: "",
      render: (snapshot) => (
        <Button
          variant="secondary"
          onClick={() => {
            onSelect(snapshot);
          }}
        >
          View
        </Button>
      )
    }
  ];

  return (
    <div style={{ overflowX: "auto" }}>
      <Table columns={columns} rows={rows} rowKey={(snapshot) => snapshot.analyticsId} emptyMessage={emptyMessage} />
    </div>
  );
};
