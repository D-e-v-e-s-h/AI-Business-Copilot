"use client";

import { useApplicationCounts } from "../../hooks/use-dashboard-overview";
import { resolveTileState } from "./overview-states";
import { OverviewTile } from "./overview-tile";
import { Stat, StatRow } from "./stat";

/**
 * How many applications this company has connected, and what state they are in.
 *
 * Five counts from five requests. `GET /api/integrations` counts what it is
 * asked to count - one optional `status`, one `pagination.total` - so the four
 * status figures are four separate answers, and the headline is the unfiltered
 * one rather than their sum. Adding them would be arithmetic this page has no
 * authority to perform: it would silently become wrong the moment a status
 * exists that these four do not name.
 *
 * `PENDING` is worth its own figure rather than folding into "not active": it
 * is where an application sits after it is created and before its tools are
 * generated, which is a job someone has to finish.
 */
const countOf = (query: { data?: { pagination: { total: number } } | undefined; isPending: boolean }): number | null | undefined =>
  query.data !== undefined ? query.data.pagination.total : query.isPending ? null : undefined;

export const ApplicationsTile = () => {
  const { total, byStatus } = useApplicationCounts();

  const state = resolveTileState([total, ...byStatus.map((entry) => entry.query)]);

  return (
    <OverviewTile
      title="Applications"
      description="Connected applications by integration status."
      permission="integration:view"
      href="/applications"
      linkLabel="Manage applications"
      state={state}
    >
      <StatRow>
        <Stat label="Total" value={countOf(total)} />
        {byStatus.map((entry) => (
          <Stat key={entry.status} label={entry.status} value={countOf(entry.query)} />
        ))}
      </StatRow>
    </OverviewTile>
  );
};
