"use client";

import { Badge, type TableColumn } from "@copilot/ui";
import type { Analytics } from "@copilot/types";

import { useAnalytics } from "../../hooks/use-analytics";
import { OVERVIEW_RECENT_LIMIT, useApplicationNames } from "../../hooks/use-dashboard-overview";
import { resolveTileState } from "./overview-states";
import { OverviewTile } from "./overview-tile";
import { TileList } from "./tile-list";

/**
 * The five most recent analytics snapshots, across every application.
 *
 * The company-wide listing, because the per-application route needs an
 * `applicationId` this page has no reason to choose for the reader - and it
 * answers with a bare array carrying no `pagination` block, so it could not say
 * how many snapshots exist.
 *
 * No chart and no trend. The metric column says how many metrics a snapshot
 * carries, which is a fact about the document; comparing two snapshots' values
 * would be a metric this backend does not calculate. `status` is a neutral badge
 * carrying whatever string arrived, exactly as the Analytics section renders it:
 * the architecture defines no enum for it, so colouring it would mean inventing
 * a meaning.
 */
export const LatestAnalyticsTile = () => {
  const query = useAnalytics({ page: 1, limit: OVERVIEW_RECENT_LIMIT });
  const applicationName = useApplicationNames();

  const state = resolveTileState([query]);
  const data = query.data;

  const columns: Array<TableColumn<Analytics>> = [
    { key: "date", header: "Date", render: (snapshot) => snapshot.date },
    {
      key: "applicationId",
      header: "Application",
      render: (snapshot) => applicationName(snapshot.applicationId)
    },
    { key: "metrics", header: "Metrics", render: (snapshot) => `${snapshot.metrics.length}` },
    { key: "status", header: "Status", render: (snapshot) => <Badge>{snapshot.status}</Badge> }
  ];

  return (
    <OverviewTile
      title="Latest analytics"
      description="Snapshots written by the scheduled reporting pipeline."
      permission="analytics:view"
      href="/analytics"
      linkLabel="Open analytics"
      state={state}
    >
      <TileList
        rows={data?.data ?? []}
        total={data?.pagination.total ?? 0}
        columns={columns}
        rowKey={(snapshot) => snapshot.analyticsId}
        emptyMessage="No snapshot has been recorded yet."
        noun="snapshots"
      />
    </OverviewTile>
  );
};
