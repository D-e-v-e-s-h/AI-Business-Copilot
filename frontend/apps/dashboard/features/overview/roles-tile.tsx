"use client";

import { OVERVIEW_COUNT_LIMIT } from "../../hooks/use-dashboard-overview";
import { useRoles } from "../../hooks/use-roles";
import { resolveTileState } from "./overview-states";
import { OverviewTile } from "./overview-tile";
import { Stat, StatRow } from "./stat";

/**
 * How many AI roles exist in this company.
 *
 * One count, not two. `GET /api/access-control/roles` takes an optional
 * `isActive`, so an active figure would be a second request - and this tile is
 * already the sixth on a page that fans out across every section. The listing
 * one click away carries the status of every role.
 *
 * `role:view` belongs to Super Admin and Admin in the frozen matrix, so a
 * Manager or below reaches a permission note here rather than a number.
 */
export const RolesTile = () => {
  const query = useRoles({ page: 1, limit: OVERVIEW_COUNT_LIMIT });

  const state = resolveTileState([query]);

  return (
    <OverviewTile
      title="Access control"
      description="AI roles defined for your company."
      permission="role:view"
      href="/access-control"
      linkLabel="Manage roles"
      state={state}
    >
      <StatRow>
        <Stat label="Roles" value={query.data?.pagination.total ?? null} />
      </StatRow>
    </OverviewTile>
  );
};
