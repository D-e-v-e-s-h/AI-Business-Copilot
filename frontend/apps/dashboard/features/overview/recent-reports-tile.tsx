"use client";

import type { TableColumn } from "@copilot/ui";
import type { Report } from "@copilot/types";

import { OVERVIEW_RECENT_LIMIT, useApplicationNames } from "../../hooks/use-dashboard-overview";
import { useReports } from "../../hooks/use-reports";
import { resolveTileState } from "./overview-states";
import { OverviewTile } from "./overview-tile";
import { TileList } from "./tile-list";

/**
 * The five most recently generated PDF reports.
 *
 * No download button: the download is a separate request against
 * `GET /api/reports/:reportId`, with its own failure modes and its own blob
 * handling, and the Reports section already owns all of it. This tile says what
 * exists and sends the reader there.
 *
 * Gated on `report-settings:view`, which is the permission the reports routes
 * require - not a `report:view`, which does not exist. In the frozen matrix that
 * is Super Admin and Admin, so a Manager sees the permission note here while
 * their analytics tile beside it loads normally.
 */
export const RecentReportsTile = () => {
  const query = useReports({ page: 1, limit: OVERVIEW_RECENT_LIMIT });
  const applicationName = useApplicationNames();

  const state = resolveTileState([query]);
  const data = query.data;

  const columns: Array<TableColumn<Report>> = [
    { key: "reportDate", header: "Report date", render: (report) => report.reportDate },
    {
      key: "applicationId",
      header: "Application",
      render: (report) => applicationName(report.applicationId)
    },
    { key: "fileName", header: "File", render: (report) => report.fileName }
  ];

  return (
    <OverviewTile
      title="Recent reports"
      description="The newest reports the scheduled pipeline produced."
      permission="report-settings:view"
      href="/reports"
      linkLabel="Open reports"
      state={state}
    >
      <TileList
        rows={data?.data ?? []}
        total={data?.pagination.total ?? 0}
        columns={columns}
        rowKey={(report) => report.reportId}
        emptyMessage="No report has been generated yet."
        noun="reports"
      />
    </OverviewTile>
  );
};
