"use client";

import { useState } from "react";
import { Button, Card, tokens } from "@copilot/ui";
import type { Analytics } from "@copilot/types";

import {
  APPLICATION_ANALYTICS_LIMITS,
  DEFAULT_APPLICATION_ANALYTICS_LIMIT,
  useApplicationAnalytics
} from "../../hooks/use-analytics";
import { AnalyticsError } from "./analytics-states";
import { AnalyticsTable } from "./analytics-table";

/**
 * One application's snapshots over an optional date range.
 *
 * There is no pager here and none is faked: this route answers with a bare
 * array and no `total`, so the honest control is a cap on how many of the most
 * recent snapshots to fetch, stated as such above the table. The backend orders
 * by date descending and offers no ordering parameter, so "most recent N" is
 * exactly what the response is.
 *
 * `from` after `to` is left to the backend, which answers 400 with a field
 * message. A second copy of that rule here could disagree with it.
 *
 * The filters are per application and are reset by remounting on
 * `applicationId` (the workspace keys this component by it) rather than by an
 * effect: an effect resets *after* the render that already fired a request with
 * the previous application's date range.
 */

const dateInputStyle = {
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text,
  background: tokens.color.background,
  padding: `${tokens.space(1)} ${tokens.space(2)}`,
  border: `1px solid ${tokens.color.border}`,
  borderRadius: tokens.radius.sm
} as const;

const filterLabelStyle = {
  display: "flex",
  alignItems: "center",
  gap: tokens.space(2),
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.textMuted
} as const;

export interface ApplicationAnalyticsProps {
  applicationId: string;
  applicationName: (applicationId: string) => string;
  onSelect: (snapshot: Analytics) => void;
}

export const ApplicationAnalytics = ({ applicationId, applicationName, onSelect }: ApplicationAnalyticsProps) => {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState<number>(DEFAULT_APPLICATION_ANALYTICS_LIMIT);

  const { data, error, isPending, isFetching } = useApplicationAnalytics(applicationId, {
    // An empty filter is omitted entirely: the backend's DTO is strict and
    // rejects `from=`, so "no filter" has to mean "no parameter".
    ...(from === "" ? {} : { from }),
    ...(to === "" ? {} : { to }),
    limit
  });

  const filtered = from !== "" || to !== "";

  return (
    <div style={{ display: "grid", gap: tokens.space(4) }}>
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: tokens.space(3) }}>
        <label style={filterLabelStyle}>
          From
          <input
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
            style={dateInputStyle}
          />
        </label>

        <label style={filterLabelStyle}>
          To
          <input
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
            style={dateInputStyle}
          />
        </label>

        <label style={filterLabelStyle}>
          Show
          <select
            value={limit}
            onChange={(event) => {
              setLimit(Number(event.target.value));
            }}
            style={{ ...dateInputStyle, minWidth: "150px" }}
          >
            {APPLICATION_ANALYTICS_LIMITS.map((option) => (
              <option key={option} value={option}>
                Most recent {option}
              </option>
            ))}
          </select>
        </label>

        {filtered ? (
          <Button
            variant="secondary"
            onClick={() => {
              setFrom("");
              setTo("");
            }}
          >
            Clear dates
          </Button>
        ) : null}
      </div>

      {error ? (
        <AnalyticsError title="Could not load analytics for this application" error={error} />
      ) : isPending ? (
        <Card description="Loading analytics…" />
      ) : (
        <Card>
          <p
            style={{ margin: `0 0 ${tokens.space(3)}`, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}
          >
            {/* The rows on screen are the previous answer while a new one is in
                flight, so the cap and the range are described only once they
                are the cap and range the rows actually came from. */}
            {isFetching
              ? "Updating…"
              : `Showing ${data.length} of the most recent ${limit} snapshots${
                  filtered ? " in the selected date range" : ""
                }. This view is capped rather than paged — the API returns no total.`}
          </p>

          <AnalyticsTable
            rows={data}
            applicationName={applicationName}
            showApplication={false}
            onSelect={onSelect}
            emptyMessage={
              filtered
                ? "No snapshots fall in this date range."
                : "No analytics have been recorded for this application yet. Snapshots are written when a scheduled report runs."
            }
          />
        </Card>
      )}
    </div>
  );
};
