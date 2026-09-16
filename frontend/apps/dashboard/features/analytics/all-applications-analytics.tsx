"use client";

import { useState } from "react";
import { Card, tokens } from "@copilot/ui";
import type { Analytics } from "@copilot/types";

import { DEFAULT_ANALYTICS_PAGE_SIZE, useAnalytics } from "../../hooks/use-analytics";
import { AnalyticsError } from "./analytics-states";
import { AnalyticsPagination } from "./analytics-pagination";
import { AnalyticsTable } from "./analytics-table";

/**
 * Every application's snapshots for the company, newest first.
 *
 * This route takes `page` and `limit` and nothing else — no application filter,
 * no date range, no ordering parameter. Picking an application in the selector
 * above switches to the other route rather than adding a filter here, because
 * the backend has no filter here to add.
 */
export interface AllApplicationsAnalyticsProps {
  applicationName: (applicationId: string) => string;
  onSelect: (snapshot: Analytics) => void;
}

export const AllApplicationsAnalytics = ({ applicationName, onSelect }: AllApplicationsAnalyticsProps) => {
  const [page, setPage] = useState(1);

  const { data, error, isPending, isFetching } = useAnalytics({ page, limit: DEFAULT_ANALYTICS_PAGE_SIZE });

  if (error) {
    return <AnalyticsError title="Could not load analytics" error={error} />;
  }

  if (isPending) {
    return <Card description="Loading analytics…" />;
  }

  return (
    <Card>
      <p style={{ margin: `0 0 ${tokens.space(3)}`, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
        All applications, newest first.
      </p>

      <AnalyticsTable
        rows={data.data}
        applicationName={applicationName}
        onSelect={onSelect}
        emptyMessage="No analytics have been recorded yet. Snapshots are written when a scheduled report runs."
      />

      <AnalyticsPagination pagination={data.pagination} isFetching={isFetching} onPageChange={setPage} />
    </Card>
  );
};
