"use client";

import { useState } from "react";
import { Card, tokens } from "@copilot/ui";

import { DEFAULT_ACTIVITY_LOG_PAGE_SIZE, useActivityLogs } from "../../hooks/use-activity-logs";
import { ActivityLogFilterBar } from "./activity-log-filter-bar";
import {
  EMPTY_FILTERS,
  RANGE_ERROR_MESSAGE,
  emptyMessageFor,
  isValidDateRange,
  toListQuery,
  type ActivityLogFilters
} from "./activity-log-filters";
import { ActivityLogsError } from "./activity-log-states";
import { ActivityLogsPagination } from "./activity-logs-pagination";
import { ActivityLogsTable } from "./activity-logs-table";

/**
 * Activity Logs - the permanent audit trail of what happened in the caller's
 * company, and who did it.
 *
 * This section reads and never writes. The backend's API table defines two
 * reads and nothing else, and its trigger table shows logs being created by
 * business operations - an application created, tools generated, report
 * settings updated, a report produced - through the internal `ActivityLogger`
 * port. An audit trail a client could write to would not be one, so there is no
 * mutation here, no invalidation and no optimistic state.
 *
 * It is a **company-wide administrative read**, gated on `activity-log:view`
 * (Super Admin and Admin in the frozen matrix). `userId` narrows within that
 * company and never widens it; `companyId` is the backend's, from the verified
 * token, and is never sent.
 *
 * Two pieces of state, deliberately: `draft` is what the reader is editing and
 * `applied` is what the listing on screen came from. Only `applied` reaches the
 * query key, so an inverted date range - refused below - never becomes a cache
 * entry, and the pager never pages a query nobody asked for.
 */
export const ActivityLogsWorkspace = () => {
  const [draft, setDraft] = useState<ActivityLogFilters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<ActivityLogFilters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [rangeError, setRangeError] = useState<string | null>(null);

  const { data, error, isPending, isFetching } = useActivityLogs(
    toListQuery(applied, page, DEFAULT_ACTIVITY_LOG_PAGE_SIZE)
  );

  /**
   * The backend's page count can shrink under a reader who is paging - logs are
   * written by operations completing, and a refetch can land on a different
   * total - which would otherwise leave them on a page that no longer exists.
   *
   * Corrected during render, from the pagination the backend just returned,
   * rather than in an effect: an effect runs after paint, which is the frame
   * that already showed the empty page (the Milestone 49 rule).
   */
  const lastPage = Math.max(data?.pagination.totalPages ?? 1, 1);

  if (data !== undefined && page > lastPage) {
    setPage(lastPage);
  }

  /**
   * Applying refuses an inverted range rather than sending it. The backend
   * refuses it too - 400 `VALIDATION_ERROR` on `query.from` - and that answer
   * still decides; checking here only means the reader is told on the fields
   * they are looking at, without a round trip and without a page of results
   * being replaced by an error card.
   */
  const applyFilters = (): void => {
    if (!isValidDateRange(draft.from, draft.to)) {
      setRangeError(RANGE_ERROR_MESSAGE);

      return;
    }

    setRangeError(null);
    setApplied(draft);
    // A filter change re-pages from the start; page 3 of one filter is rarely
    // page 3 of another.
    setPage(1);
  };

  /**
   * A refused range keeps its message until the reader fixes it, not until they
   * submit again: leaving `aria-invalid` on two fields that now hold a valid
   * range would tell a screen reader something untrue about what is on screen.
   */
  const changeDraft = (next: ActivityLogFilters): void => {
    setDraft(next);

    if (rangeError !== null && isValidDateRange(next.from, next.to)) {
      setRangeError(null);
    }
  };

  const clearFilters = (): void => {
    setRangeError(null);
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setPage(1);
  };

  return (
    <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
      <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>Activity Logs</h1>

      <Card description="Every recorded operation in your company, newest first. Logs are written by the operations themselves and cannot be edited or removed from here.">
        <ActivityLogFilterBar
          filters={draft}
          applied={applied}
          rangeError={rangeError}
          isFetching={isFetching}
          onChange={changeDraft}
          onApply={applyFilters}
          onClear={clearFilters}
        />
      </Card>

      {error ? (
        <ActivityLogsError error={error} />
      ) : isPending ? (
        <Card description="Loading activity logs…" />
      ) : (
        <Card>
          <div style={{ display: "grid", gap: tokens.space(4) }}>
            {/* The rows on screen are the previous answer while a new one is in
                flight, so the count is described only once it is the count the
                rows actually came from. */}
            <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
              {isFetching ? "Updating…" : `${data.pagination.total} matching log${data.pagination.total === 1 ? "" : "s"}.`}
            </p>

            <ActivityLogsTable logs={data.data} emptyMessage={emptyMessageFor(applied)} />

            <ActivityLogsPagination
              page={page}
              pagination={data.pagination}
              isFetching={isFetching}
              onPageChange={setPage}
            />
          </div>
        </Card>
      )}
    </div>
  );
};
